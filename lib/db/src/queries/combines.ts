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
  basis: "companies_house" | "same_name";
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
    select t.id as combine_id, o.id, o.name, o.slug, t.basis, t.created_at, t.moved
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
      where c.basis = 'same_name' and c.undone_at is null`)).rows as { id: number }[];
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
