import { sql } from "drizzle-orm";
import { db } from "../index";

/**
 * Suggested links: places where two things in our data MAY be the same, or MAY be linked,
 * but the sources give no shared ID. Every suggestion is INFERRED (a name match), never merged,
 * and shown with what it rests on, so a reader can check it.
 */

const NORM = (col: ReturnType<typeof sql>) =>
  sql`regexp_replace(regexp_replace(lower(${col}), '[^a-z0-9]', '', 'g'), '(limited|ltd|plc)$', '')`;

export type NameInRecordMatch = {
  recordId: number;
  personId: number;
  orgId: number;
  nameAsWritten: string;
  kind: "Gift" | "Hospitality" | "Meeting" | "Travel" | "Other";
  date: string | null;
};

/**
 * Ministers' gifts, hospitality and meetings records give the other party as written, sometimes
 * several in one line. Each part whose name equals an organisation page's name (ignoring case,
 * spaces, punctuation and "Limited/Ltd/PLC") is a suggested link between the minister and it.
 */
let matchCache: { at: number; data: Promise<NameInRecordMatch[]> } | null = null;
export function getNameMatchesInRecords(): Promise<NameInRecordMatch[]> {
  if (matchCache && Date.now() - matchCache.at < 10 * 60_000) return matchCache.data;
  const data = loadNameMatches();
  matchCache = { at: Date.now(), data };
  data.catch(() => (matchCache = null));
  return data;
}

async function loadNameMatches(): Promise<NameInRecordMatch[]> {
  const r = await db.execute(sql`
    with parts as materialized (
      select r.id, r.person_id, r.date, r.title, trim(p) as nm
      from records r, regexp_split_to_table(trim(split_part(r.title, ' – ', 2)), '\\s*(,|;| and | & )\\s*') p
      where r.external_id_type = 'ministers_transparency' and r.organisation_id is null and r.person_id is not null
        and r.review_status in ('auto_ingested', 'human_checked', 'corrected')
        and position(' – ' in r.title) > 0
    ),
    orgs as materialized (
      select id, ${NORM(sql`name`)} as k from organisations
      where coalesce(org_type, '') not ilike 'individual%'
    )
    select distinct on (p.id, o.id) p.id as record_id, p.person_id, o.id as org_id, p.nm, p.date::date::text as date,
      case when p.title ilike 'Ministerial gift%' then 'Gift'
           when p.title ilike 'Ministerial hospitality%' then 'Hospitality'
           when p.title ilike 'Ministerial meeting%' then 'Meeting'
           when p.title ilike 'Ministerial travel%' then 'Travel' else 'Other' end as kind
    from parts p join orgs o on o.k = ${NORM(sql`p.nm`)}
    where length(o.k) >= 4`);
  return (r.rows as any[]).map((x) => ({ recordId: Number(x.record_id), personId: Number(x.person_id), orgId: Number(x.org_id), nameAsWritten: String(x.nm), kind: x.kind, date: x.date }));
}

type Ref = { name: string; slug: string | null };
export type SuggestedLinks = {
  namedInRecords: { person: Ref; org: Ref; orgs: Ref[]; namesAsWritten: string[]; kinds: string[]; count: number; first: string | null; last: string | null; recordIds: number[] }[];
  companiesHouse: { person: Ref; officerName: string; role: string; company: Ref; appointed: string | null; resigned: string | null; status: string }[];
  sameName: { orgs: Ref[] }[];
  builtAt: string;
};

let cache: { at: number; data: SuggestedLinks } | null = null;

/** Name without a leading title, so "Mr Christopher Harborne" groups with "Christopher Harborne". */
const NO_TITLE = sql`regexp_replace(name, '^(mr|mrs|ms|miss|mx|dr|sir|dame|lord|lady)\\.?\\s+', '', 'i')`;

export async function getSuggestedLinks(): Promise<SuggestedLinks> {
  if (cache && Date.now() - cache.at < 10 * 60_000) return cache.data;

  const matches = await getNameMatchesInRecords();
  const ids = (xs: number[]) => (xs.length ? xs : [0]);
  const personIds = [...new Set(matches.map((m) => m.personId))];
  const orgIds = [...new Set(matches.map((m) => m.orgId))];
  const ppl = await db.execute(sql`select id, name, slug from people where id in (${sql.join(ids(personIds).map((i) => sql`${i}`), sql`, `)})`);
  const org = await db.execute(sql`select id, name, slug from organisations where id in (${sql.join(ids(orgIds).map((i) => sql`${i}`), sql`, `)})`);
  const P = new Map((ppl.rows as any[]).map((x) => [Number(x.id), { name: String(x.name), slug: x.slug ?? null }]));
  const O = new Map((org.rows as any[]).map((x) => [Number(x.id), { name: String(x.name), slug: x.slug ?? null }]));
  const groups = new Map<string, SuggestedLinks["namedInRecords"][number]>();
  const seen = new Map<string, Set<number>>();
  for (const m of matches) {
    const o = O.get(m.orgId);
    if (!o) continue;
    // Several pages can share one name; they make one suggestion, listing each page.
    const k = `${m.personId}|${o.name.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/(limited|ltd|plc)$/, "")}`;
    let g = groups.get(k);
    if (!g) groups.set(k, (g = { person: P.get(m.personId)!, org: o, orgs: [], namesAsWritten: [], kinds: [], count: 0, first: null, last: null, recordIds: [] }));
    if (!g.orgs.some((x) => x.slug === o.slug)) g.orgs.push(o);
    const seenIds = seen.get(k) ?? new Set<number>();
    seen.set(k, seenIds);
    if (seenIds.has(m.recordId)) continue;
    seenIds.add(m.recordId);
    if (!g.namesAsWritten.includes(m.nameAsWritten)) g.namesAsWritten.push(m.nameAsWritten);
    if (!g.kinds.includes(m.kind)) g.kinds.push(m.kind);
    g.count++;
    if (m.date && (!g.first || m.date < g.first)) g.first = m.date;
    if (m.date && (!g.last || m.date > g.last)) g.last = m.date;
    if (g.recordIds.length < 20) g.recordIds.push(m.recordId);
  }
  const namedInRecords = [...groups.values()]
    .filter((g) => g.person && g.org)
    .sort((a, b) => a.person.name.localeCompare(b.person.name) || a.org.name.localeCompare(b.org.name));

  let companiesHouse: SuggestedLinks["companiesHouse"] = [];
  try {
    const ch = await db.execute(sql`
      select p.name as person_name, p.slug as person_slug, co.name as officer_name, co.officer_role,
        o.name as org_name, o.slug as org_slug, co.appointed_on::text as appointed, co.resigned_on::text as resigned,
        cm.review_status::text as status
      from ch_person_matches cm
      join ch_officers co on co.id = cm.ch_officer_id
      join people p on p.id = cm.person_id
      left join organisations o on o.companies_house_id = co.company_number
      where cm.review_status = 'unreviewed'
      order by p.name, o.name`);
    companiesHouse = (ch.rows as any[]).map((x) => ({
      person: { name: String(x.person_name), slug: x.person_slug ?? null },
      officerName: String(x.officer_name),
      role: String(x.officer_role ?? "officer").replace(/-/g, " "),
      company: { name: String(x.org_name ?? "Company"), slug: x.org_slug ?? null },
      appointed: x.appointed ?? null,
      resigned: x.resigned ?? null,
      status: String(x.status),
    }));
  } catch {
    companiesHouse = []; // Companies House tables not created yet
  }

  const same = await db.execute(sql`
    select json_agg(json_build_object('name', name, 'slug', slug) order by name, slug) as orgs
    from organisations where slug is not null and length(${NORM(NO_TITLE)}) >= 4
    group by ${NORM(NO_TITLE)} having count(*) > 1
    order by min(lower(name))`);
  const sameName = (same.rows as any[]).map((x) => ({ orgs: x.orgs as Ref[] }));

  const data: SuggestedLinks = { namedInRecords, companiesHouse, sameName, builtAt: new Date().toISOString() };
  cache = { at: Date.now(), data };
  return data;
}
