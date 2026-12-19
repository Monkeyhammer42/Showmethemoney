import { db } from "../index";
import { sql } from "drizzle-orm";
import {
  aggregatedDonations,
  donorsAlsoSuppliers,
  giftsAndMeetings,
  interestsAndSpeeches,
  lateRegistrations,
  meetingsAndContracts,
  revolvingDoor,
} from "./crosschecks";
import { getOwnershipFor } from "./ownership";

/**
 * Plain facts for the "In short" box at the top of a person or organisation page:
 * which registers they appear in (with counts and date ranges), how many names records
 * link them to, current roles, and which cross-checks include them. No scores or rankings.
 */

const iso = (d: unknown) => {
  if (!d) return null;
  const x = d instanceof Date ? d : new Date(String(d));
  return Number.isNaN(x.getTime()) ? null : x.toISOString().slice(0, 10);
};

async function crossCheckHits(type: "person" | "organisation", id: number, slug: string) {
  const hits: { id: string; count: number }[] = [];
  const add = (cid: string, n: number) => n > 0 && hits.push({ id: cid, count: n });
  const safe = async <T>(f: () => Promise<T>) => {
    try {
      return await f();
    } catch {
      return null; // a check that cannot run (e.g. table not created yet) is simply left out
    }
  };

  if (type === "person") {
    const late = await safe(lateRegistrations);
    add("late-registrations", late?.find((p) => p.person.id === id)?.entries.length ?? 0);
  }
  if (type === "organisation") {
    const agg = await safe(aggregatedDonations);
    add("aggregated-donations", agg?.filter((g) => g.org?.id === id).reduce((n, g) => n + g.items.length, 0) ?? 0);
    const own = await safe(() => getOwnershipFor(id));
    add("same-owner", own?.length ?? 0);
    const ds = await safe(donorsAlsoSuppliers);
    add("donors-suppliers", ds?.some((o) => o.org.id === id) ? 1 : 0);
  }
  for (const [cid, f] of [
    ["meetings-contracts", meetingsAndContracts],
    ["gifts-meetings", giftsAndMeetings],
  ] as [string, () => Promise<{ orgs: unknown[] }[]>][]) {
    const d = await safe(f);
    let n = 0;
    for (const dept of d ?? [])
      for (const o of dept.orgs as { org: { id: number } | null; meetings: { minister: { slug: string } | null }[] }[]) {
        if (type === "organisation" && o.org?.id === id) n++;
        if (type === "person" && o.meetings.some((m) => m.minister?.slug === slug)) n++;
      }
    add(cid, n);
  }
  const rev = await safe(revolvingDoor);
  add("revolving-door", rev?.items.filter((a) => (type === "person" ? a.person.id === id : a.org?.id === id)).length ?? 0);
  const sp = await safe(interestsAndSpeeches);
  add(
    "interests-speeches",
    type === "person"
      ? (sp?.find((p) => p.person.id === id)?.orgs.reduce((n, o) => n + o.speeches.length, 0) ?? 0)
      : (sp?.reduce((n, p) => n + p.orgs.filter((o) => o.org.id === id).reduce((m, o) => m + o.speeches.length, 0), 0) ?? 0),
  );
  return hits;
}

export async function getSummary(type: "person" | "organisation", slug: string) {
  const table = type === "person" ? sql`people` : sql`organisations`;
  const found = await db.execute(sql`select id, name from ${table} where slug = ${slug} limit 1`);
  const ent = found.rows[0] as { id: number; name: string } | undefined;
  if (!ent) return null;
  const id = Number(ent.id);
  const mine =
    type === "person" ? sql`r.person_id = ${id}` : sql`(r.organisation_id = ${id} or r.recipient_organisation_id = ${id})`;

  const registers = await db.execute(sql`
    select s.name as source, count(*)::int as n, min(r.date) as first, max(r.date) as last,
           sum(case when r.directness = 'inferred' then 1 else 0 end)::int as inferred
    from records r join sources s on s.id = r.source_id
    where ${mine} and r.is_active
    group by s.name order by s.name`);

  const linked = await db.execute(sql`
    select
      count(distinct case when ${type === "person" ? sql`true` : sql`false`} then coalesce(r.organisation_id, r.recipient_organisation_id) end)::int as orgs_for_person,
      count(distinct r.person_id)::int as people,
      count(distinct r.appg_id)::int as appgs,
      count(distinct case when r.organisation_id = ${id} then r.recipient_organisation_id when r.recipient_organisation_id = ${id} then r.organisation_id end)::int as orgs_for_org
    from records r where ${mine} and r.is_active`);
  const l = linked.rows[0] as any;

  const latest = await db.execute(sql`
    select r.id, r.title, r.date from records r where ${mine} and r.is_active and r.date is not null
    order by r.date desc limit 1`);

  let roles: string[] = [];
  if (type === "person") {
    const r = await db.execute(sql`
      select title from person_roles where person_id = ${id} and end_date is null and role_kind in ('government_post', 'opposition_post', 'other_post', 'committee_membership')
      order by case role_kind when 'government_post' then 0 when 'opposition_post' then 1 when 'committee_membership' then 3 when 'other_post' then 2 else 3 end, start_date desc nulls last
      limit 4`);
    roles = (r.rows as { title: string }[]).map((x) => x.title);
  }

  let secondJobs = 0;
  if (type === "person") {
    try {
      const sj = await db.execute(sql`select count(*)::int as n from second_job_payments where person_id = ${id}`);
      secondJobs = Number((sj.rows[0] as any)?.n ?? 0);
    } catch {
      secondJobs = 0; // table not created yet
    }
  }
  // Organisations whose names are the same once case, spaces, punctuation and "Limited/Ltd/PLC"
  // are ignored. Shown so readers can check both pages; never merged (a name match is not proof).
  let sameName: SameNamePage[] = [];
  let own = { orgType: null as string | null, donations: 0, donationTotal: 0 };
  if (type === "organisation") {
    sameName = await sameNamePages(id);
    const o = (await db.execute(sql`select o.org_type,
        (select count(*)::int from records r where r.organisation_id = o.id and r.record_type = 'donation' and r.is_active) as n,
        (select coalesce(sum(r.amount), 0)::float8 from records r where r.organisation_id = o.id and r.record_type = 'donation' and r.is_active) as t
      from organisations o where o.id = ${id}`)).rows[0] as any;
    if (o) own = { orgType: o.org_type, donations: Number(o.n), donationTotal: Number(o.t) };
  }
  const lt = latest.rows[0] as any;
  return {
    name: ent.name,
    type,
    registers: (registers.rows as any[]).map((r) => ({ source: String(r.source), count: Number(r.n), first: iso(r.first), last: iso(r.last), inferred: Number(r.inferred) })),
    linked: {
      organisations: type === "person" ? Number(l.orgs_for_person) : Number(l.orgs_for_org),
      people: type === "person" ? 0 : Number(l.people),
      appgs: Number(l.appgs),
    },
    roles,
    latest: lt ? { recordId: Number(lt.id), title: String(lt.title), date: iso(lt.date) } : null,
    crossChecks: await crossCheckHits(type, id, slug),
    secondJobs,
    sameName,
    own,
  };
}

export type SameNamePage = { name: string; slug: string; orgType: string | null; donations: number; donationTotal: number };

const TITLES = /^(mr|mrs|ms|miss|mx|dr|prof|sir|dame|lord|lady|baroness|the rt hon|rt hon)\.?\s+/i;
const HONOURS = /\s+(obe|mbe|cbe|kbe|dbe|kc|qc)$/i;
/** Name with titles, honours, punctuation and company endings removed, e.g. "Mr Christopher Harborne" → "christopher harborne". */
export function plainName(name: string): string {
  let n = name.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  for (let i = 0; i < 3; i++) n = n.replace(TITLES, "").replace(HONOURS, "").trim();
  return n.replace(/\s+(limited|ltd|plc)$/, "").trim();
}
const firstLast = (n: string) => {
  const w = n.split(" ");
  return w.length >= 2 ? `${w[0]} ${w[w.length - 1]}` : n;
};

/**
 * Other pages whose names are the same once titles, punctuation and company endings are ignored.
 * For individual donors, the first and last names are enough ("Mr Ben Peter Delo" / "Ben Delo"),
 * because the Electoral Commission often gives one person several donor IDs. Never merged.
 */
export async function sameNamePages(id: number): Promise<SameNamePage[]> {
  const me = (await db.execute(sql`select name, org_type from organisations where id = ${id}`)).rows[0] as { name: string; org_type: string | null } | undefined;
  if (!me) return [];
  const plain = plainName(me.name);
  if (plain.replace(/ /g, "").length < 3) return [];
  const words = plain.split(" ");
  const last = words[words.length - 1];
  const isPerson = me.org_type === "Individual donor";
  const cands = (await db.execute(sql`
    select o.id, o.name, o.slug, o.org_type,
      (select count(*)::int from records r where r.organisation_id = o.id and r.record_type = 'donation' and r.is_active) as donations,
      (select coalesce(sum(r.amount), 0)::float8 from records r where r.organisation_id = o.id and r.record_type = 'donation' and r.is_active) as total
    from organisations o
    where o.id <> ${id} and o.name ilike ${"%" + last + "%"}
    limit 400`)).rows as any[];
  return cands
    .filter((c) => {
      const p = plainName(c.name);
      if (p === plain) return true;
      const bothPeople = isPerson || c.org_type === "Individual donor";
      return bothPeople && words.length >= 2 && firstLast(p) === firstLast(plain);
    })
    .slice(0, 12)
    .map((c) => ({ name: c.name, slug: c.slug, orgType: c.org_type, donations: Number(c.donations), donationTotal: Number(c.total) }));
}
