/**
 * Combine duplicate organisation pages.
 *
 * Why: each source keys organisations its own way. The Electoral Commission gives a body a new
 * donor number for many donations (13 "Doha Forum" donor numbers), and the MPs' register and the
 * business-appointment letters key on the name within that source only. So one body ends up
 * with many pages, and its links are split between them.
 *
 * Rules (agreed with the site owner):
 * 1. Same Companies House number → one page. Verified.
 * 2. Same name, once case, a leading "The", Ltd/Limited/PLC/LLP and punctuation are ignored →
 *    one page, but only when at least one page is a body the Electoral Commission lists as an
 *    organisation (company, union, party, public fund, "other" and so on) and no page is
 *    listed as an individual. Inferred, and shown as such.
 * 3. A body written as "Full Name (ABC)" and a page named just "ABC" → one page, only when the
 *    letters are the initials of the words before them. Inferred.
 * 4. Individual donors: the same name once capitals, punctuation, spacing and titles (Mr, Dr, Sir …)
 *    are ignored, AND the same Electoral Commission donor type ("Individual", or "Impermissible Donor"
 *    for a name with no company word) → one page. Inferred.
 *    The name must have at least two words. Near matches (nicknames, one letter different, one page
 *    without a donor type) are never combined: the duplicate checker lists them for review.
 * People (MPs, peers and other members) are never combined by name here.
 * Pages carrying two different Companies House numbers are never combined. Pairs an admin has
 * marked as different are never combined again.
 *
 * Nothing is deleted. The folded-in page's row stays; every row moved to the kept page is listed
 * in organisation_combines.moved so the combine can be undone exactly.
 *
 * Which page keeps everything: the one with a Companies House number, then one with an Electoral
 * Commission registered-body number, then the one that already holds the most records, then the
 * oldest. Records moved by a same-name combine count as inferred links, so keeping the page that
 * already holds most records keeps the fewest records depending on a name match. This choice is
 * internal; nothing is shown in that order.
 */
import { db } from "../index";
import { sql } from "drizzle-orm";
import { BODY_WORD, bracketAcronym, donorNameKey, isDonorNameType, isIndividualType, stripDeregistered } from "./nameKeys";
import { tidyKeptSlugs, undoSlugSwap } from "./tidySlugs";

type Ex = { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };

/** Electoral Commission donor types that are bodies, not individuals. */
const BODY_TYPES = [
  "company",
  "trade union",
  "political party",
  "registered political party",
  "public fund",
  "public body",
  "unincorporated association",
  "members association",
  "friendly society",
  "limited liability partnership",
  "building society",
  "trust",
  "third party",
  "other",
];
const INDIVIDUAL_TYPES = ["individual donor", "individual", "impermissible donor"];

/** The name used to decide "same name". Kept strict on purpose. */
export function orgNameKey(name: string): string {
  // A "[De-registered …]" ending stays part of the name: the Electoral Commission lists a party that
  // registered again as a separate registration, so the two are not combined (the party filter
  // offers them as one choice instead).
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’'`]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/^the /, "")
    .replace(/ (limited|ltd|plc|llp|lp)$/g, "")
    .replace(/ (limited|ltd|plc|llp|lp)$/g, "")
    .trim();
}

/**
 * Each column that points at an organisation, and how to move it. (speech_searches is left out:
 * it only notes which name pairs Hansard was searched for, and is filled in again by the next search.)
 */
const MOVES: { key: string; table: string; col: string; where?: string; unique?: string[] }[] = [
  { key: "records.organisation_id", table: "records", col: "organisation_id" },
  { key: "records.recipient_organisation_id", table: "records", col: "recipient_organisation_id" },
  { key: "archived_interests.organisation_id", table: "archived_interests", col: "organisation_id" },
  { key: "ch_person_matches.organisation_id", table: "ch_person_matches", col: "organisation_id" },
  { key: "government_contracts.organisation_id", table: "government_contracts", col: "organisation_id" },
  { key: "planning_applications.organisation_id", table: "planning_applications", col: "organisation_id" },
  { key: "speech_mentions.organisation_id", table: "speech_mentions", col: "organisation_id", unique: ["person_id", "contribution_ext_id"] },
  { key: "entity_identities.entity_id", table: "entity_identities", col: "entity_id", where: "entity_type = 'organisation'" },
  { key: "entity_links.from_entity_id", table: "entity_links", col: "from_entity_id", where: "from_entity_type = 'organisation'" },
  { key: "entity_links.to_entity_id", table: "entity_links", col: "to_entity_id", where: "to_entity_type = 'organisation'" },
  { key: "relationships.source_entity_id", table: "relationships", col: "source_entity_id", where: "source_entity_type = 'organisation'" },
  { key: "relationships.target_entity_id", table: "relationships", col: "target_entity_id", where: "target_entity_type = 'organisation'" },
];

async function moveRows(tx: Ex, fromId: number, toId: number) {
  fromId = Math.trunc(Number(fromId));
  toId = Math.trunc(Number(toId));
  // Every column is moved in one statement (one trip to the database instead of one per column).
  const parts = MOVES.map((m, i) => {
    const extra = m.where ? ` and ${m.where}` : "";
    // Rows that would clash with a row the kept page already has stay where they are.
    const clash = m.unique?.length
      ? ` and not exists (select 1 from ${m.table} x where x.${m.col} = ${toId} and ${m.unique.map((u) => `x.${u} is not distinct from t.${u}`).join(" and ")})`
      : "";
    return `m${i} as (update ${m.table} t set ${m.col} = ${toId} where t.${m.col} = ${fromId}${extra}${clash} returning t.id)`;
  });
  const cols = MOVES.map((_, i) => `(select coalesce(array_agg(id order by id), '{}') from m${i}) as m${i}`);
  const r = await tx.execute(sql.raw(`with ${parts.join(", ")} select ${cols.join(", ")}`));
  const row = (r.rows[0] ?? {}) as Record<string, unknown>;
  const moved: Record<string, number[]> = {};
  MOVES.forEach((m, i) => {
    const ids = ((row[`m${i}`] as unknown[] | null) ?? []).map((x) => Number(x));
    if (ids.length) moved[m.key] = ids;
  });
  return moved;
}

/** Fold one page into another, inside a transaction, and log it. */
export async function combineOrganisationInto(
  keptId: number,
  mergedId: number,
  basis: "companies_house" | "same_name" | "name_variant" | "acronym" | "donor_name",
  nameKey: string | null,
  reasons?: string[],
) {
  return db.transaction(async (tx) => {
    const t = tx as unknown as Ex;
    const orgs = (await t.execute(sql`select id, org_type, companies_house_id from organisations where id in (${keptId}, ${mergedId})`)).rows as {
      id: number;
      org_type: string | null;
      companies_house_id: string | null;
    }[];
    const k = orgs.find((o) => Number(o.id) === keptId);
    const m = orgs.find((o) => Number(o.id) === mergedId);
    if (!k || !m) throw new Error("Organisation not found");
    if (k.companies_house_id && m.companies_house_id && k.companies_house_id !== m.companies_house_id) {
      throw new Error("Different Companies House numbers: not combined");
    }
    const moved: Record<string, unknown> = await moveRows(t, mergedId, keptId);
    // The kept page takes the folded-in page's type or company number only where it has none.
    const fill: Record<string, string | null> = {};
    if (!k.org_type && m.org_type) fill.org_type = null;
    if (!k.companies_house_id && m.companies_house_id) fill.companies_house_id = null;
    if (Object.keys(fill).length) {
      moved.keptFilled = fill; // the kept page's values before, for undo
      await t.execute(
        sql`update organisations set org_type = coalesce(org_type, ${m.org_type}), companies_house_id = coalesce(companies_house_id, ${m.companies_house_id}), updated_at = now() where id = ${keptId}`,
      );
    }
    await t.execute(
      sql`insert into organisation_combines (merged_id, kept_id, basis, name_key, moved, reasons)
          values (${mergedId}, ${keptId}, ${basis}, ${nameKey}, ${JSON.stringify(moved)}::jsonb, ${reasons ? JSON.stringify(reasons) : null}::jsonb)`,
    );
    // Open "possible duplicate" suggestions for this pair are settled by the combine.
    await t.execute(
      sql`update entity_duplicate_suggestions set review_status = 'accepted', reviewed_by = 'combine', reviewed_at = now()
          where entity_type = 'organisation' and review_status = 'unreviewed'
            and entity_id_low = ${Math.min(keptId, mergedId)} and entity_id_high = ${Math.max(keptId, mergedId)}`,
    );
  });
}

/** Undo a combine exactly: rows moved by it and still on the kept page go back; the pair is blocked from now on. */
export async function undoOrganisationCombine(combineId: number, by: string, note?: string, opts: { block?: boolean } = {}) {
  return db.transaction(async (tx) => {
    const t = tx as unknown as Ex;
    const c = (await t.execute(sql`select * from organisation_combines where id = ${combineId} and undone_at is null`)).rows[0] as
      | { merged_id: number; kept_id: number; moved: Record<string, unknown> }
      | undefined;
    if (!c) throw new Error("Combine not found or already undone");
    const keptId = Number(c.kept_id);
    const mergedId = Number(c.merged_id);
    // Anything folded into the merged page later has to come out first.
    const later = (await t.execute(sql`select id from organisation_combines where kept_id = ${mergedId} and undone_at is null`)).rows as { id: number }[];
    if (later.length) throw new Error("Undo the combines into this page first");
    for (const m of MOVES) {
      const ids = (c.moved[m.key] as number[] | undefined) ?? [];
      if (!ids.length) continue;
      await t.execute(
        sql`update ${sql.raw(m.table)} set ${sql.raw(m.col)} = ${mergedId} where ${sql.raw(m.col)} = ${keptId} and id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`,
      );
    }
    const fill = c.moved.keptFilled as Record<string, string | null> | undefined;
    if (fill) {
      if ("org_type" in fill) await t.execute(sql`update organisations set org_type = ${fill.org_type} where id = ${keptId}`);
      if ("companies_house_id" in fill) await t.execute(sql`update organisations set companies_house_id = ${fill.companies_house_id} where id = ${keptId}`);
    }
    await undoSlugSwap(t, "organisation", keptId, mergedId, c.moved.slugSwap as { kept: string; merged: string } | undefined);
    await t.execute(sql`update organisation_combines set undone_at = now(), undone_by = ${by} where id = ${combineId}`);
    if (opts.block !== false) {
      await t.execute(
        sql`insert into organisation_combine_blocks (org_id_low, org_id_high, note, created_by) values (${Math.min(keptId, mergedId)}, ${Math.max(keptId, mergedId)}, ${note ?? null}, ${by})
            on conflict do nothing`,
      );
    }
    return { keptId, mergedId };
  });
}

type Org = { id: number; name: string; org_type: string | null; ch: string | null; official: boolean; recs: number };

/** Order for choosing the page that keeps everything (see the note at the top). */
const keepOrder = (a: Org, b: Org) =>
  (a.ch ? 0 : 1) - (b.ch ? 0 : 1) ||
  (a.official ? 0 : 1) - (b.official ? 0 : 1) ||
  Number(b.recs) - Number(a.recs) ||
  Number(a.id) - Number(b.id);
export type CombinePlan = {
  keptId: number;
  mergedId: number;
  basis: "companies_house" | "same_name" | "acronym" | "donor_name";
  nameKey: string | null;
  keptName: string;
  mergedName: string;
  reasons?: string[];
};

/** Work out which pages to combine. Pure planning: changes nothing. */
export async function planOrganisationCombines(): Promise<CombinePlan[]> {
  const rows = (await db.execute(sql`
    select o.id, o.name, o.org_type, nullif(upper(trim(o.companies_house_id)), '') as ch,
      exists (select 1 from entity_identities ei where ei.entity_type = 'organisation' and ei.entity_id = o.id and ei.identity_type = 'ec_regulated_entity_id') as official,
      (select count(*) from records r where r.organisation_id = o.id) + (select count(*) from records r where r.recipient_organisation_id = o.id) as recs
    from organisations o
    where not exists (select 1 from organisation_combines c where c.merged_id = o.id and c.undone_at is null)
    order by o.id`)).rows as Org[];
  const blocks = new Set(
    ((await db.execute(sql`select org_id_low, org_id_high from organisation_combine_blocks`)).rows as { org_id_low: number; org_id_high: number }[]).map(
      (b) => `${b.org_id_low}-${b.org_id_high}`,
    ),
  );
  const blocked = (a: number, b: number) => blocks.has(`${Math.min(a, b)}-${Math.max(a, b)}`);
  const plans: CombinePlan[] = [];
  const gone = new Set<number>();
  const byId = new Map(rows.map((r) => [Number(r.id), r]));

  // Keep the first page; fold in every other page that is not blocked against the kept page.
  const fold = (group: Org[], basis: CombinePlan["basis"], nameKey: string | null, why?: (kept: Org, o: Org) => string[]) => {
    const live = group.filter((o) => !gone.has(Number(o.id)));
    if (live.length < 2) return;
    const kept = [...live].sort(keepOrder)[0];
    for (const o of live) {
      if (o === kept || blocked(Number(kept.id), Number(o.id))) continue;
      plans.push({ keptId: Number(kept.id), mergedId: Number(o.id), basis, nameKey, keptName: kept.name, mergedName: o.name, reasons: why?.(kept, o) });
      gone.add(Number(o.id));
    }
  };

  // 1. Same Companies House number.
  const byCh = new Map<string, Org[]>();
  for (const r of rows) if (r.ch) (byCh.get(r.ch) ?? byCh.set(r.ch, []).get(r.ch)!).push(r);
  for (const [, g] of byCh) fold(g, "companies_house", null);

  // 2. Same name, bodies only.
  const byName = new Map<string, Org[]>();
  for (const r of rows) {
    if (gone.has(Number(r.id))) continue;
    const k = orgNameKey(r.name);
    if (k.length < 3) continue;
    (byName.get(k) ?? byName.set(k, []).get(k)!).push(r);
  }
  for (const [k, g] of byName) {
    if (g.length < 2) continue;
    const types = g.map((o) => (o.org_type ?? "").trim().toLowerCase());
    if (types.some((t) => INDIVIDUAL_TYPES.includes(t))) continue;
    if (!types.some((t) => BODY_TYPES.includes(t))) continue;
    const chs = new Set(g.map((o) => o.ch).filter(Boolean));
    if (chs.size > 1) continue;
    // Pages folded in by number may be the kept page of another number group: use what is left.
    fold(
      g.filter((o) => byId.has(Number(o.id))),
      "same_name",
      k,
    );
  }

  // 3. "Full Name (ABC)" and "ABC", bodies only.
  const byKey = new Map<string, Org[]>();
  for (const r of rows) if (!gone.has(Number(r.id))) (byKey.get(orgNameKey(r.name)) ?? byKey.set(orgNameKey(r.name), []).get(orgNameKey(r.name))!).push(r);
  for (const r of rows) {
    if (gone.has(Number(r.id)) || isIndividualType(r.org_type)) continue;
    const acr = bracketAcronym(stripDeregistered(r.name));
    if (!acr) continue;
    const short = (byKey.get(acr.toLowerCase()) ?? []).filter((o) => !gone.has(Number(o.id)) && o.id !== r.id && !isIndividualType(o.org_type));
    if (!short.length) continue;
    if (new Set([r, ...short].map((o) => o.ch).filter(Boolean)).size > 1) continue;
    fold([r, ...short], "acronym", acr.toLowerCase(), (kept, o) => {
      const [long, abbr] = bracketAcronym(kept.name) ? [kept, o] : [o, kept];
      return [`“${long.name}” gives “${abbr.name}” in brackets as its short name, and the letters are the initials of the full name.`, "Neither page is listed as an individual. This is a name match (inferred)."];
    });
  }

  // 4. Individual donors: same cleaned name and the same donor type.
  const byDonor = new Map<string, Org[]>();
  for (const r of rows) {
    if (gone.has(Number(r.id)) || !isDonorNameType(r.org_type) || r.ch || BODY_WORD.test(r.name)) continue;
    const k = donorNameKey(r.name);
    if (k.split(" ").length < 2) continue;
    const key = `${(r.org_type ?? "").trim().toLowerCase()}|${k}`;
    (byDonor.get(key) ?? byDonor.set(key, []).get(key)!).push(r);
  }
  for (const [key, g] of byDonor) {
    if (g.length < 2) continue;
    fold(g, "donor_name", key.split("|")[1]!, (kept, o) => [
      `Both pages have the same Electoral Commission donor type (${kept.org_type}), and the names are the same once capitals, punctuation, spacing and titles are ignored (“${kept.name}” / “${o.name}”).`,
      "The Electoral Commission does not give individual donors a lasting number, so this is a name match (inferred). It can be undone.",
    ]);
  }
  return plans;
}

/** Plan and carry out every combine. With dryRun, only reports. */
/**
 * Where an earlier run kept the wrong page of a group (by the order above), take that group's
 * combines apart again (without blocking them) so this run combines it around the right page.
 */
export async function reselectKeptPages(opts: { dryRun?: boolean; log?: (s: string) => void } = {}) {
  const log = opts.log ?? (() => {});
  const rows = (await db.execute(sql`
    select c.id, c.kept_id, c.merged_id, c.moved,
      k.companies_house_id k_ch, m.companies_house_id m_ch,
      exists (select 1 from entity_identities ei where ei.entity_type = 'organisation' and ei.entity_id = c.kept_id and ei.identity_type = 'ec_regulated_entity_id'
              and not ei.id::text in (select jsonb_array_elements_text(coalesce(c2.moved->'entity_identities.entity_id', '[]'::jsonb)) from organisation_combines c2 where c2.kept_id = c.kept_id and c2.undone_at is null)) k_official
    from organisation_combines c join organisations k on k.id = c.kept_id join organisations m on m.id = c.merged_id
    where c.undone_at is null
      and not exists (select 1 from organisation_combines x where x.merged_id = c.kept_id and x.undone_at is null)
    order by c.kept_id, c.id`)).rows as any[];
  const identityIds = rows.flatMap((r) => ((r.moved?.["entity_identities.entity_id"] as number[]) ?? []).map(Number));
  const officialIds = new Set<number>();
  for (let i = 0; i < identityIds.length; i += 5000) {
    const part = identityIds.slice(i, i + 5000);
    const r = (await db.execute(sql`select id from entity_identities where identity_type = 'ec_regulated_entity_id' and id in (${sql.join(part.map((x) => sql`${x}`), sql`, `)})`)).rows as { id: number }[];
    for (const x of r) officialIds.add(Number(x.id));
  }
  const groups = new Map<number, any[]>();
  for (const r of rows) (groups.get(Number(r.kept_id)) ?? groups.set(Number(r.kept_id), []).get(Number(r.kept_id))!).push(r);
  let regrouped = 0;
  for (const [keptId, cs] of groups) {
    const movedRecs = (c: any) => ((c.moved?.["records.organisation_id"] ?? []).length + (c.moved?.["records.recipient_organisation_id"] ?? []).length) as number;
    const keptNow = Number(
      ((await db.execute(sql`select (select count(*) from records where organisation_id = ${keptId}) + (select count(*) from records where recipient_organisation_id = ${keptId}) n`)).rows[0] as any).n,
    );
    const members: Org[] = [
      {
        id: keptId,
        name: "",
        org_type: null,
        ch: cs[0].k_ch || null,
        official: !!cs[0].k_official,
        recs: keptNow - cs.reduce((t, c) => t + movedRecs(c), 0),
      },
      ...cs.map((c) => ({
        id: Number(c.merged_id),
        name: "",
        org_type: null,
        ch: c.m_ch || null,
        official: ((c.moved?.["entity_identities.entity_id"] as number[]) ?? []).some((i) => officialIds.has(Number(i))),
        recs: movedRecs(c),
      })),
    ];
    const best = [...members].sort(keepOrder)[0];
    if (best.id === keptId) continue;
    regrouped++;
    if (opts.dryRun) continue;
    // Newest first, so each undo finds its rows where it left them.
    for (const c of [...cs].reverse()) await undoOrganisationCombine(Number(c.id), "reselect", "Taken apart to keep a better page", { block: false });
  }
  if (regrouped) log(`  ${regrouped} groups taken apart to be combined around a better page`);
  return regrouped;
}

export async function runOrganisationCombines(opts: { dryRun?: boolean; log?: (s: string) => void } = {}) {
  const log = opts.log ?? (() => {});
  const regrouped = await reselectKeptPages(opts);
  const plans = await planOrganisationCombines();
  const summary = { companies_house: 0, same_name: 0, acronym: 0, donor_name: 0, failed: 0, regrouped };
  for (const p of plans) {
    if (opts.dryRun) {
      summary[p.basis]++;
      continue;
    }
    try {
      await combineOrganisationInto(p.keptId, p.mergedId, p.basis, p.nameKey, p.reasons);
      summary[p.basis]++;
    } catch (e) {
      summary.failed++;
      log(`  not combined: ${p.mergedName} (${p.mergedId}) into ${p.keptName} (${p.keptId}): ${e instanceof Error ? e.message : e}`);
    }
  }
  if (!opts.dryRun) await tidyKeptSlugs("organisation", opts);
  return { plans, summary };
}
