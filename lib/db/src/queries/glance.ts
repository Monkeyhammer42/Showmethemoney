import { db } from "../index";
import { sql } from "drizzle-orm";
import { KIND_SQL } from "./insights";

/**
 * "Money at a glance" for one person or organisation: amounts stated in its records by year,
 * and who the other side was, per kind of record. Facts only: totals of amounts as stated,
 * counts of records. Lists are A to Z, never ordered by size.
 */
export type GlanceGroup = {
  key: string;
  kind: string;
  role: "from" | "to" | "person";
  label: string;
  records: number;
  amount: number;
  /** Records in this group with no amount stated. */
  noAmount: number;
  inferred: number;
  others: number;
  list: {
    type: "person" | "organisation" | "appg" | null;
    name: string;
    slug: string | null;
    records: number;
    amount: number;
    first: string | null;
    last: string | null;
    inferred: boolean;
  }[];
};
export type Glance = {
  name: string;
  years: { year: number; group: string; amount: number; records: number }[];
  groups: GlanceGroup[];
  linked: { people: number; organisations: number; appgs: number };
  undated: number;
};

const LABELS: Record<string, string> = {
  "money:from": "Donations and support it gave",
  "money:to": "Donations and support it received",
  "contract:from": "Public contracts it was awarded, by buyer",
  "contract:to": "Public contracts it awarded, by supplier",
  "gift:from": "Gifts, visits and hospitality it gave",
  "gift:to": "Gifts, visits and hospitality it received",
  "work:from": "Paid work it gave, as declared by the person paid",
  "work:to": "Paid work, as declared",
  "contact:from": "Ministers' meetings, gifts and hospitality recorded with it",
  "contact:to": "Ministers' meetings, gifts and hospitality recorded with it",
  "declared:from": "Other declared interests naming it",
  "declared:to": "Other declared interests naming it",
  "money:person": "Donations and support received",
  "gift:person": "Gifts, visits and hospitality received",
  "work:person": "Paid work, as declared",
  "contract:person": "Public contracts",
  "contact:person": "Meetings, gifts and hospitality recorded as a minister",
  "declared:person": "Other declared interests",
  "public:from": "Public funding it paid to parties (listed in the donations register)",
  "public:to": "Public funding received (for example Short money and grants), listed in the donations register",
  "public:person": "Public funding received, listed in the donations register",
  "advice:from": "Business appointment advice naming it (ACOBA)",
  "advice:to": "Business appointment advice naming it (ACOBA)",
  "advice:person": "Business appointment advice (ACOBA)",
};
const ORDER = ["money", "public", "contract", "gift", "work", "contact", "advice", "declared"];
/** As KIND_SQL, with public funding and ACOBA advice kept apart for this summary. */
const GLANCE_KIND = sql`case
  when r.record_type = 'donation' and r.title like 'Public Funds from %' then 'public'
  when r.record_type = 'business_appointment' then 'advice'
  else ${KIND_SQL} end`;
const MAX_LIST = 2000;
const iso = (d: unknown) => (d == null ? null : new Date(d as string).toISOString().slice(0, 10));

export async function getGlance(type: "person" | "organisation", slug: string): Promise<Glance | null> {
  const table = type === "person" ? sql`people` : sql`organisations`;
  const found = (await db.execute(sql`select id, name from ${table} where slug = ${slug} limit 1`)).rows[0] as any;
  if (!found) return null;
  const id = Number(found.id);

  const role =
    type === "person" ? sql`'person'` : sql`case when r.organisation_id = ${id} then 'from' else 'to' end`;
  const where = type === "person" ? sql`r.person_id = ${id}` : sql`(r.organisation_id = ${id} or r.recipient_organisation_id = ${id})`;
  // The other side of each record, seen from the name being viewed.
  const other =
    type === "person"
      ? sql`case when o.id is not null then 'organisation:' || o.id when ro.id is not null then 'organisation:' || ro.id when a.id is not null then 'appg:' || a.id end`
      : sql`case when r.organisation_id = ${id} then
               case when p.id is not null then 'person:' || p.id when ro.id is not null and ro.id <> ${id} then 'organisation:' || ro.id when a.id is not null then 'appg:' || a.id end
             else case when o.id is not null then 'organisation:' || o.id when p.id is not null then 'person:' || p.id end end`;

  const base = sql`
    select r.id, r.date, r.amount, r.directness::text as directness, ${GLANCE_KIND} as kind, ${role} as role, ${other} as other
    from records r
    join sources s on s.id = r.source_id
    left join interest_details i on i.record_id = r.id
    left join people p on p.id = r.person_id
    left join organisations o on o.id = r.organisation_id and o.id <> ${id}
    left join organisations ro on ro.id = r.recipient_organisation_id
    left join appgs a on a.id = r.appg_id
    where r.is_active and r.review_status in ('auto_ingested', 'human_checked', 'corrected') and ${where}`;

  const [yearsQ, groupsQ, listQ, linkedQ, undatedQ] = await Promise.all([
    db.execute(sql`with b as (${base})
      select extract(year from date)::int as year, kind || ':' || role as grp, sum(coalesce(amount, 0))::float as amount, count(*)::int as records
      from b where date is not null group by 1, 2 order by 1`),
    db.execute(sql`with b as (${base})
      select kind, role, count(*)::int as records, sum(coalesce(amount, 0))::float as amount,
             count(*) filter (where amount is null or amount = 0)::int as no_amount,
             count(*) filter (where directness = 'inferred')::int as inferred,
             count(distinct other)::int as others
      from b group by 1, 2`),
    db.execute(sql`with b as (${base}),
      g as (select kind, role, other, count(*)::int as records, sum(coalesce(amount, 0))::float as amount,
                   min(date) as first, max(date) as last, bool_and(directness = 'inferred') as inferred
            from b where other is not null group by 1, 2, 3)
      select g.*, split_part(other, ':', 1) as otype,
             coalesce(pp.name, oo.name, aa.name) as name, coalesce(pp.slug, oo.slug, aa.slug) as slug
      from g
      left join people pp on split_part(other, ':', 1) = 'person' and pp.id = split_part(other, ':', 2)::int
      left join organisations oo on split_part(other, ':', 1) = 'organisation' and oo.id = split_part(other, ':', 2)::int
      left join appgs aa on split_part(other, ':', 1) = 'appg' and aa.id = split_part(other, ':', 2)::int
      order by lower(coalesce(pp.name, oo.name, aa.name))`),
    db.execute(sql`with b as (${base})
      select count(distinct other) filter (where other like 'person:%')::int as people,
             count(distinct other) filter (where other like 'organisation:%')::int as organisations,
             count(distinct other) filter (where other like 'appg:%')::int as appgs from b`),
    db.execute(sql`with b as (${base}) select count(*)::int as n from b where date is null`),
  ]);

  const lists = new Map<string, GlanceGroup["list"]>();
  for (const r of listQ.rows as any[]) {
    const k = `${r.kind}:${r.role}`;
    const l = lists.get(k) ?? [];
    if (l.length < MAX_LIST)
      l.push({
        type: r.otype ?? null,
        name: String(r.name ?? "Not named"),
        slug: r.slug ?? null,
        records: Number(r.records),
        amount: Number(r.amount),
        first: iso(r.first),
        last: iso(r.last),
        inferred: !!r.inferred,
      });
    lists.set(k, l);
  }
  const groups: GlanceGroup[] = (groupsQ.rows as any[])
    .map((r) => {
      const key = `${r.kind}:${r.role}`;
      return {
        key,
        kind: String(r.kind),
        role: r.role,
        label: LABELS[key] ?? key,
        records: Number(r.records),
        amount: Number(r.amount),
        noAmount: Number(r.no_amount),
        inferred: Number(r.inferred),
        others: Number(r.others),
        list: lists.get(key) ?? [],
      } as GlanceGroup;
    })
    .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.role.localeCompare(b.role));

  const l = linkedQ.rows[0] as any;
  return {
    name: String(found.name),
    years: (yearsQ.rows as any[]).map((r) => ({ year: Number(r.year), group: String(r.grp), amount: Number(r.amount), records: Number(r.records) })),
    groups,
    linked: { people: Number(l?.people ?? 0), organisations: Number(l?.organisations ?? 0), appgs: Number(l?.appgs ?? 0) },
    undated: Number((undatedQ.rows[0] as any)?.n ?? 0),
  };
}

/**
 * Starting points for the Connections page: names that appear in a cross-check, the first
 * one A to Z from each, so a visitor sees something before typing. Not a selection by size.
 */
export async function getConnectionExamples() {
  const { donorsAlsoSuppliers, meetingsAndContracts, lateRegistrations, revolvingDoor } = await import("./crosschecks");
  type Ex = { key: string; name: string; type: "person" | "organisation"; why: string };
  const out: Ex[] = [];
  let pair: { from: Ex; to: Ex } | null = null;
  const safe = async <T,>(f: () => Promise<T>) => {
    try {
      return await f();
    } catch {
      return null;
    }
  };
  const ds = (await safe(donorsAlsoSuppliers)) as any[] | null;
  if (ds?.length) {
    const o = ds[0];
    const ex: Ex = { key: `organisation:${o.org.id}`, name: o.org.name, type: "organisation", why: "Gave donations and holds public contracts" };
    out.push(ex);
    const d = (o.donations as any[]).find((x) => x.slug && x.type);
    if (d) pair = { from: ex, to: { key: `${d.type}:${d.slug}`, name: d.name, type: d.type, why: "Received a donation from it" } };
  }
  const mc = (await safe(meetingsAndContracts)) as any[] | null;
  const mo = mc?.flatMap((d: any) => d.orgs).find((o: any) => o.org && !out.some((x) => x.key === `organisation:${o.org.id}`));
  if (mo) out.push({ key: `organisation:${mo.org.id}`, name: mo.org.name, type: "organisation", why: "Met a department and holds its contracts" });
  const lr = (await safe(lateRegistrations)) as any[] | null;
  if (lr?.length) out.push({ key: `person:${lr[0].person.id}`, name: lr[0].person.name, type: "person", why: "Registered an interest after the 28-day deadline" });
  const rd = (await safe(revolvingDoor)) as any;
  const ri = rd?.items?.[0];
  if (ri) out.push({ key: `person:${ri.person.id}`, name: ri.person.name, type: "person", why: "Former minister with a new role" });
  return { examples: out, pair };
}
