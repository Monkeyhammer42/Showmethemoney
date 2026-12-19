import { db } from "../index";
import { sql } from "drizzle-orm";

/**
 * Companies on this site that Companies House lists under the same owner, controller or director.
 *
 * Three kinds of group, each worded and marked by how sure the link is:
 *  - "parent":   a company Companies House lists as a person with significant control of the
 *                member companies, identified by its own registration number (verified).
 *  - "director": the same officer ID (company secretaries are left out: secretarial firms serve
 *                thousands of unrelated companies) on each company's officer list. Companies House gives one
 *                ID per officer appointment list, so this is their own link (verified).
 *  - "psc":      individuals with significant control who share a name and month and year of
 *                birth. Companies House does not give these an ID across companies, so the
 *                link is inferred.
 * Only groups with at least two companies on this site, and at least one company with
 * donation or contract records, are returned.
 */

type Money = { donations: number; donationTotal: number; contracts: number; contractTotal: number; first: string | null; last: string | null };
export type OwnershipCompany = {
  org: { id: number; name: string; slug: string };
  companyNumber: string;
  role: string | null;
  from: string | null;
  to: string | null;
  money: Money;
};
export type OwnershipGroup = {
  kind: "parent" | "director" | "psc";
  key: string;
  name: string;
  /** For "director": everyone listed as an officer of exactly these companies (merged into one group). */
  people: string[];
  verified: boolean;
  /** For "parent": the parent company's own page here, if it has one. */
  parentOrg: { id: number; name: string; slug: string } | null;
  parentNumber: string | null;
  /** The parent company's own donations and contracts, when it has a page here. */
  parentMoney: Money | null;
  companies: OwnershipCompany[];
  totals: { donations: number; donationTotal: number; contracts: number; contractTotal: number };
};

const iso = (d: unknown) => {
  if (!d) return null;
  const x = d instanceof Date ? d : new Date(String(d));
  return Number.isNaN(x.getTime()) ? null : x.toISOString().slice(0, 10);
};
/** Companies House writes individuals as "SURNAME, Forename Middle, Title"; show "Title Forename Middle Surname". */
const displayName = (n: string) => {
  const parts = n.split(",").map((x) => x.trim()).filter(Boolean);
  if (parts.length < 2 || parts[0] !== parts[0].toUpperCase()) return n;
  const surname = parts[0].toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (m) => m.toUpperCase());
  return [...parts.slice(2), parts[1], surname].join(" ");
};
const padNo = (s: string) => {
  const t = s.replace(/\s+/g, "").toUpperCase();
  return /^\d+$/.test(t) ? t.padStart(8, "0") : t;
};

let cache: { at: number; groups: OwnershipGroup[] } | null = null;

export async function getOwnershipGroups(): Promise<OwnershipGroup[]> {
  if (cache && Date.now() - cache.at < 10 * 60 * 1000) return cache.groups;

  const orgRows = await db.execute(sql`
    select o.id, o.name, o.slug, upper(o.companies_house_id) as ch from organisations o where o.companies_house_id is not null`);
  const orgByNo = new Map<string, { id: number; name: string; slug: string }>();
  for (const r of orgRows.rows as any[]) if (!orgByNo.has(padNo(r.ch))) orgByNo.set(padNo(r.ch), { id: Number(r.id), name: r.name, slug: r.slug });

  // What each company on the site gave (donations it made) and won (contracts as supplier).
  const moneyRows = await db.execute(sql`
    select r.organisation_id as id,
      sum(case when r.record_type = 'donation' or i.interest_type = 'Donations and other support (including loans) for activities as an MP' then 1 else 0 end)::int as donations,
      coalesce(sum(case when r.record_type = 'donation' or i.interest_type = 'Donations and other support (including loans) for activities as an MP' then r.amount end), 0)::float as donation_total,
      sum(case when r.record_type = 'contract' then 1 else 0 end)::int as contracts,
      coalesce(sum(case when r.record_type = 'contract' then r.amount end), 0)::float as contract_total,
      min(r.date) as first, max(r.date) as last
    from records r left join interest_details i on i.record_id = r.id
    where r.is_active and r.organisation_id in (select id from organisations where companies_house_id is not null)
      and (r.record_type in ('donation', 'contract') or i.interest_type = 'Donations and other support (including loans) for activities as an MP')
    group by r.organisation_id`);
  const money = new Map<number, Money>();
  for (const r of moneyRows.rows as any[])
    money.set(Number(r.id), {
      donations: Number(r.donations),
      donationTotal: Number(r.donation_total),
      contracts: Number(r.contracts),
      contractTotal: Number(r.contract_total),
      first: iso(r.first),
      last: iso(r.last),
    });
  const none: Money = { donations: 0, donationTotal: 0, contracts: 0, contractTotal: 0, first: null, last: null };

  const groups = new Map<string, OwnershipGroup>();
  const add = (
    g: Omit<OwnershipGroup, "companies" | "totals" | "parentMoney" | "people">,
    companyNumber: string,
    role: string | null,
    from: unknown,
    to: unknown,
  ) => {
    const org = orgByNo.get(padNo(companyNumber));
    if (!org) return;
    const k = `${g.kind}|${g.key}`;
    if (!groups.has(k)) groups.set(k, { ...g, people: [g.name], parentMoney: g.parentOrg ? (money.get(g.parentOrg.id) ?? none) : null, companies: [], totals: { donations: 0, donationTotal: 0, contracts: 0, contractTotal: 0 } });
    const grp = groups.get(k)!;
    if (grp.companies.some((c) => c.org.id === org.id)) return;
    grp.companies.push({ org, companyNumber: padNo(companyNumber), role, from: iso(from), to: iso(to), money: money.get(org.id) ?? none });
  };

  // Directors and other officers: Companies House's own officer ID.
  const officers = await db.execute(sql`
    select o.ch_officer_id, o.name, o.officer_role, o.appointed_on, o.resigned_on, o.company_number
    from ch_officers o
    where o.officer_role not ilike '%secretary%'
      and o.ch_officer_id in (select ch_officer_id from ch_officers where officer_role not ilike '%secretary%'
                              group by ch_officer_id having count(distinct company_number) > 1)`);
  for (const r of officers.rows as any[])
    add({ kind: "director", key: r.ch_officer_id, name: displayName(r.name), verified: true, parentOrg: null, parentNumber: null }, r.company_number, r.officer_role, r.appointed_on, r.resigned_on);

  // Individuals with significant control: same name and month and year of birth (inferred).
  const pscs = await db.execute(sql`
    with p as (
      select *, lower(regexp_replace(name, '\\s+', ' ', 'g')) || '|' || coalesce(dob_month::text, '') || '|' || coalesce(dob_year::text, '') as k
      from ch_psc_individuals where dob_year is not null)
    select k, name, notified_on, ceased_on, company_number from p
    where k in (select k from p group by k having count(distinct company_number) > 1)`);
  for (const r of pscs.rows as any[])
    add({ kind: "psc", key: r.k, name: displayName(r.name), verified: false, parentOrg: null, parentNumber: null }, r.company_number, "person with significant control", r.notified_on, r.ceased_on);

  // Companies listed as having significant control of other companies (by registration number).
  const corp = await db.execute(sql`
    select c.company_number, e ->> 'name' as name, e -> 'identification' ->> 'registration_number' as reg,
           e ->> 'notified_on' as notified_on, e ->> 'ceased_on' as ceased_on
    from ch_company_cache c, jsonb_array_elements(case when jsonb_typeof(c.pscs_json) = 'array' then c.pscs_json else '[]'::jsonb end) e
    where (e ->> 'kind') like 'corporate-entity%' and coalesce(e -> 'identification' ->> 'registration_number', '') <> ''`);
  for (const r of corp.rows as any[]) {
    const no = padNo(String(r.reg));
    add({ kind: "parent", key: no, name: r.name, verified: true, parentOrg: orgByNo.get(no) ?? null, parentNumber: no }, r.company_number, "controlled by", r.notified_on, r.ceased_on);
  }

  // One group per set of companies: board members who sit on exactly the same companies are listed together.
  const merged = new Map<string, OwnershipGroup>();
  for (const g of groups.values()) {
    if (g.kind !== "director") {
      merged.set(`${g.kind}|${g.key}`, g);
      continue;
    }
    const k = `director|${g.companies.map((c) => c.org.id).sort((a, b) => a - b).join(",")}`;
    const m = merged.get(k);
    if (!m) merged.set(k, g);
    else if (!m.people.includes(g.name)) m.people.push(g.name);
  }
  for (const g of merged.values()) {
    g.people.sort((a, b) => a.localeCompare(b));
    if (g.kind === "director") g.name = g.people[0];
  }

  const out = [...merged.values()]
    .filter(
      (g) =>
        (g.companies.length > 1 || (g.kind === "parent" && g.parentOrg)) &&
        (g.companies.some((c) => c.money.donations || c.money.contracts) || !!g.parentMoney?.donations || !!g.parentMoney?.contracts),
    )
    .map((g) => {
      g.companies.sort((a, b) => a.org.name.localeCompare(b.org.name));
      for (const c of g.parentMoney ? [...g.companies, { money: g.parentMoney }] : g.companies) {
        g.totals.donations += c.money.donations;
        g.totals.donationTotal += c.money.donationTotal;
        g.totals.contracts += c.money.contracts;
        g.totals.contractTotal += c.money.contractTotal;
      }
      return g;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  cache = { at: Date.now(), groups: out };
  return out;
}

/** Groups that include one organisation, for its page. */
export async function getOwnershipFor(orgId: number) {
  return (await getOwnershipGroups()).filter((g) => g.companies.some((c) => c.org.id === orgId) || g.parentOrg?.id === orgId);
}
