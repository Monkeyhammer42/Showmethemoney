/**
 * Reading combined organisation pages (see ingestion/combineOrganisations.ts for how pages are combined).
 */
import { db } from "../index";
import { sql } from "drizzle-orm";

/** SQL condition: the organisation alias `o` is not a page folded into another. */
export const notFolded = (alias = "o") =>
  sql.raw(`not exists (select 1 from organisation_combines fc where fc.merged_id = ${alias}.id and fc.undone_at is null)`);

/** The same condition for a Drizzle column holding an organisation id. */
export const notFoldedId = (col: unknown) =>
  sql`not exists (select 1 from organisation_combines fc where fc.merged_id = ${col} and fc.undone_at is null)`;

/** The page an organisation's records now live on: itself, or the page it was folded into (followed to the end). */
export async function keptOrganisationId(id: number): Promise<number> {
  let cur = id;
  for (let i = 0; i < 10; i++) {
    const r = (await db.execute(sql`select kept_id from organisation_combines where merged_id = ${cur} and undone_at is null order by id desc limit 1`)).rows[0] as
      | { kept_id: number }
      | undefined;
    if (!r) return cur;
    cur = Number(r.kept_id);
  }
  return cur;
}

/** The kept page's slug for any organisation slug, or null when the slug is unknown. */
export async function keptOrganisationSlug(slug: string): Promise<string | null> {
  const o = (await db.execute(sql`select id from organisations where slug = ${slug} limit 1`)).rows[0] as { id: number } | undefined;
  if (!o) return null;
  const k = await keptOrganisationId(Number(o.id));
  const r = (await db.execute(sql`select slug from organisations where id = ${k}`)).rows[0] as { slug: string };
  return r.slug;
}

export type CombinedPage = {
  combineId: number;
  id: number;
  name: string;
  slug: string;
  basis: "companies_house" | "same_name" | "name_variant" | "acronym" | "donor_name";
  /** Why, in plain English, when the duplicate checker combined it. */
  reasons: string[];
  /** How the source identifies the folded-in page, e.g. "Electoral Commission donor 104267". */
  identifiers: string[];
  records: number;
  combinedAt: string;
};

const ID_WORDS: Record<string, string> = {
  ec_donor_id: "Electoral Commission donor",
  ec_regulated_entity_id: "Electoral Commission registered body",
  companies_house_number: "Companies House number",
  "name_in:rmfi:counterparty": "Name in the MPs' register",
  "name_in:business-appointments": "Name in business appointment advice",
  "name_in:contracts:buyer": "Name in Contracts Finder",
};

/** Pages folded into this one (and into those), A to Z. */
export async function getCombinedPages(orgId: number): Promise<CombinedPage[]> {
  const rows = (await db.execute(sql`
    with recursive t as (
      select c.* from organisation_combines c where c.kept_id = ${orgId} and c.undone_at is null
      union all
      select c.* from organisation_combines c join t on c.kept_id = t.merged_id where c.undone_at is null
    )
    select t.id as combine_id, o.id, o.name, o.slug, t.basis, t.created_at, t.moved, t.reasons
    from t join organisations o on o.id = t.merged_id
    order by o.name, o.id`)).rows as any[];
  const identityIds = rows.flatMap((r) => ((r.moved?.["entity_identities.entity_id"] as number[]) ?? []).map(Number));
  const ids = identityIds.length
    ? ((await db.execute(sql`select id, identity_type, identity_value from entity_identities where id in (${sql.join(identityIds.map((i) => sql`${i}`), sql`, `)})`))
        .rows as { id: number; identity_type: string; identity_value: string }[])
    : [];
  const byId = new Map(ids.map((i) => [Number(i.id), i]));
  return rows.map((r) => {
    const m = r.moved ?? {};
    const recs = new Set([...((m["records.organisation_id"] as number[]) ?? []), ...((m["records.recipient_organisation_id"] as number[]) ?? [])]);
    const identifiers = ((m["entity_identities.entity_id"] as number[]) ?? [])
      .map((i) => byId.get(Number(i)))
      .filter((i): i is { id: number; identity_type: string; identity_value: string } => !!i)
      .map((i) => (i.identity_type.startsWith("name_in:") ? `${ID_WORDS[i.identity_type] ?? "Name in a source"}` : `${ID_WORDS[i.identity_type] ?? i.identity_type} ${i.identity_value}`));
    return {
      combineId: Number(r.combine_id),
      id: Number(r.id),
      name: String(r.name),
      slug: String(r.slug),
      basis: r.basis,
      reasons: Array.isArray(r.reasons) ? r.reasons.map(String) : [],
      identifiers,
      records: recs.size,
      combinedAt: new Date(r.created_at).toISOString(),
    };
  });
}

/** Record ids that reached a page only through a same-name combine: their link to that page is inferred. */
export async function recordIdsCombinedByName(): Promise<Set<number>> {
  try {
    const r = (await db.execute(sql`
      select distinct (x)::int as id from organisation_combines c,
        jsonb_array_elements_text(coalesce(c.moved->'records.organisation_id', '[]'::jsonb) || coalesce(c.moved->'records.recipient_organisation_id', '[]'::jsonb)) x
      where c.basis in ('same_name', 'name_variant', 'acronym', 'donor_name') and c.undone_at is null`)).rows as { id: number }[];
    return new Set(r.map((x) => Number(x.id)));
  } catch {
    return new Set();
  }
}

/** Every combine, for the admin page: newest first, optionally only one kept page or basis. */
export async function listOrganisationCombines(opts: { basis?: string; q?: string; limit?: number; offset?: number } = {}) {
  const limit = Math.min(200, Math.max(1, opts.limit ?? 50));
  const offset = Math.max(0, opts.offset ?? 0);
  const q = opts.q?.trim() ? `%${opts.q.trim()}%` : null;
  const where = sql`c.undone_at is null ${opts.basis ? sql`and c.basis = ${opts.basis}` : sql``} ${q ? sql`and (k.name ilike ${q} or m.name ilike ${q})` : sql``}`;
  const total = Number(
    ((await db.execute(sql`select count(*) n from organisation_combines c join organisations k on k.id = c.kept_id join organisations m on m.id = c.merged_id where ${where}`)).rows[0] as any).n,
  );
  const items = (await db.execute(sql`
    select c.id, c.basis, c.created_at, k.id kept_id, k.name kept_name, k.slug kept_slug, m.id merged_id, m.name merged_name, m.slug merged_slug,
      m.org_type merged_type, k.org_type kept_type
    from organisation_combines c join organisations k on k.id = c.kept_id join organisations m on m.id = c.merged_id
    where ${where}
    order by k.name, m.id limit ${limit} offset ${offset}`)).rows;
  return { total, items };
}

export async function getOrganisationIdBySlug(slug: string): Promise<number | null> {
  const r = (await db.execute(sql`select id from organisations where slug = ${slug} limit 1`)).rows[0] as { id: number } | undefined;
  return r ? Number(r.id) : null;
}

// ---------------------------------------------------------------- people

/** SQL condition for a column holding a person id: the person is not folded into another page. */
export const notFoldedPersonId = (col: unknown) =>
  sql`not exists (select 1 from person_combines pc where pc.merged_id = ${col} and pc.undone_at is null)`;

/** The kept page's slug for any person slug (itself when not folded), or null when unknown. */
export async function keptPersonSlug(slug: string): Promise<string | null> {
  const p = (await db.execute(sql`select id from people where slug = ${slug} limit 1`)).rows[0] as { id: number } | undefined;
  if (!p) return null;
  let cur = Number(p.id);
  try {
    for (let i = 0; i < 10; i++) {
      const r = (await db.execute(sql`select kept_id from person_combines where merged_id = ${cur} and undone_at is null order by id desc limit 1`)).rows[0] as
        | { kept_id: number }
        | undefined;
      if (!r) break;
      cur = Number(r.kept_id);
    }
  } catch {
    return slug; // table missing on an old database
  }
  if (cur === Number(p.id)) return slug;
  const r = (await db.execute(sql`select slug from people where id = ${cur}`)).rows[0] as { slug: string };
  return r.slug;
}

export type CombinedPersonPage = {
  combineId: number;
  id: number;
  name: string;
  slug: string;
  basis: "person_checked";
  strength: "verified" | "inferred";
  reasons: string[];
  identifiers: string[];
  records: number;
  combinedAt: string;
};

const PERSON_ID_WORDS: Record<string, string> = {
  ec_regulated_entity_id: "Electoral Commission recipient",
  scottish_parliament_person_id: "Scottish Parliament person",
  ni_assembly_person_id: "Northern Ireland Assembly person",
  parliament_member_id: "UK Parliament member",
};

/** Person pages folded into this one (and into those), A to Z. */
export async function getCombinedPersonPages(personId: number): Promise<CombinedPersonPage[]> {
  let rows: any[];
  try {
    rows = (await db.execute(sql`
      with recursive t as (
        select c.* from person_combines c where c.kept_id = ${personId} and c.undone_at is null
        union all
        select c.* from person_combines c join t on c.kept_id = t.merged_id where c.undone_at is null
      )
      select t.id as combine_id, p.id, p.name, p.slug, t.strength, t.reasons, t.created_at, t.moved
      from t join people p on p.id = t.merged_id
      order by p.name, p.id`)).rows as any[];
  } catch {
    return [];
  }
  const identityIds = rows.flatMap((r) => ((r.moved?.["entity_identities.entity_id"] as number[]) ?? []).map(Number));
  const ids = identityIds.length
    ? ((await db.execute(sql`select id, identity_type, identity_value from entity_identities where id in (${sql.join(identityIds.map((i) => sql`${i}`), sql`, `)})`))
        .rows as { id: number; identity_type: string; identity_value: string }[])
    : [];
  const byId = new Map(ids.map((i) => [Number(i.id), i]));
  return rows.map((r) => {
    const m = r.moved ?? {};
    const identifiers = ((m["entity_identities.entity_id"] as number[]) ?? [])
      .map((i) => byId.get(Number(i)))
      .filter((i): i is { id: number; identity_type: string; identity_value: string } => !!i && !!PERSON_ID_WORDS[i.identity_type])
      .map((i) => `${PERSON_ID_WORDS[i.identity_type]} ${i.identity_value}`);
    const mid = m.keptFilled?.merged_parliament_member_id;
    if (mid) identifiers.unshift(`UK Parliament member ${mid}`);
    return {
      combineId: Number(r.combine_id),
      id: Number(r.id),
      name: String(r.name),
      slug: String(r.slug),
      basis: "person_checked" as const,
      strength: r.strength === "verified" ? ("verified" as const) : ("inferred" as const),
      reasons: Array.isArray(r.reasons) ? r.reasons.map(String) : [],
      identifiers,
      records: ((m["records.person_id"] as number[]) ?? []).length,
      combinedAt: new Date(r.created_at).toISOString(),
    };
  });
}

/** Record ids that reached a person page through a combine the checker inferred: their link to that page is inferred. */
export async function recordIdsCombinedIntoPeople(): Promise<Set<number>> {
  try {
    const r = (await db.execute(sql`
      select distinct (x)::int as id from person_combines c, jsonb_array_elements_text(coalesce(c.moved->'records.person_id', '[]'::jsonb)) x
      where c.strength = 'inferred' and c.undone_at is null`)).rows as { id: number }[];
    return new Set(r.map((x) => Number(x.id)));
  } catch {
    return new Set();
  }
}

/** What the duplicate checker decided, for the public "Duplicate checks" page. */
export async function listDuplicateChecks(opts: { decision?: string; entityType?: string; q?: string; limit?: number; offset?: number } = {}) {
  const limit = Math.min(200, Math.max(1, opts.limit ?? 50));
  const offset = Math.max(0, opts.offset ?? 0);
  const q = opts.q?.trim() ? `%${opts.q.trim()}%` : null;
  const where = sql`1=1
    ${opts.decision ? sql`and d.decision = ${opts.decision}` : sql``}
    ${opts.entityType ? sql`and d.entity_type = ${opts.entityType}` : sql``}
    ${q ? sql`and (d.name_low ilike ${q} or d.name_high ilike ${q})` : sql``}`;
  try {
    const counts = (await db.execute(sql`select d.entity_type, d.decision, count(*)::int n from duplicate_checks d group by 1, 2`)).rows as {
      entity_type: string;
      decision: string;
      n: number;
    }[];
    const total = Number(((await db.execute(sql`select count(*)::int n from duplicate_checks d where ${where}`)).rows[0] as any).n);
    const items = (await db.execute(sql`
      select d.id, d.entity_type, d.decision, d.strength, d.reasons, d.checked_at,
        d.entity_id_low a_id, d.name_low a_name, d.entity_id_high b_id, d.name_high b_name,
        case when d.entity_type = 'person' then (select slug from people where id = d.entity_id_low) else (select slug from organisations where id = d.entity_id_low) end a_slug,
        case when d.entity_type = 'person' then (select slug from people where id = d.entity_id_high) else (select slug from organisations where id = d.entity_id_high) end b_slug
      from duplicate_checks d where ${where}
      order by case d.decision when 'same' then 0 when 'unsure' then 1 when 'grouped' then 2 else 3 end, lower(d.name_low), d.id
      limit ${limit} offset ${offset}`)).rows as any[];
    return {
      counts,
      total,
      items: items.map((r) => ({
        id: Number(r.id),
        entityType: r.entity_type as "person" | "organisation",
        decision: r.decision as "same" | "different" | "unsure" | "grouped",
        strength: (r.strength ?? null) as "verified" | "inferred" | null,
        reasons: Array.isArray(r.reasons) ? r.reasons.map(String) : [],
        checkedAt: new Date(r.checked_at).toISOString(),
        a: { id: Number(r.a_id), name: String(r.a_name), slug: r.a_slug ?? null },
        b: { id: Number(r.b_id), name: String(r.b_name), slug: r.b_slug ?? null },
      })),
    };
  } catch {
    return { counts: [], total: 0, items: [] };
  }
}
