import { db } from "../index";
import { sql } from "drizzle-orm";
import { getOwnershipFor, type OwnershipGroup } from "./ownership";
import { hasArchivedInterests } from "./archived";

/**
 * Money trails, industries and second jobs. Facts and dates from the records only;
 * lists are A to Z, totals are sums of the amounts stated in the records.
 */

const iso = (d: unknown) => {
  if (!d) return null;
  const x = d instanceof Date ? d : new Date(String(d));
  return Number.isNaN(x.getTime()) ? null : x.toISOString().slice(0, 10);
};
const n = (v: unknown) => (v == null ? null : Number(v));
type Ref = { type: "person" | "organisation" | "appg"; id: number; name: string; slug: string };

// ---------- shared: one record as a timeline event ----------

export type TrailKind = "money" | "contract" | "contact" | "work" | "gift" | "declared";
export type TrailEvent = {
  recordId: number;
  date: string | null;
  kind: TrailKind;
  lane: string;
  title: string;
  amount: number | null;
  other: Ref | null;
  inferred: boolean;
  /** True when the record does not involve the person or organisation the trail is about (an organisation's own record with someone else). */
  context?: boolean;
  /** An older register entry (archived_interests), which has no record page; recordId is then that entry's id. */
  archived?: boolean;
};
export type TrailLane = { key: string; ref: Ref; relation: string };
/** Something that lasted: a post, a committee seat, a regular paid job, a directorship. */
export type TrailSpan = { lane: string; label: string; start: string; end: string | null; kind: "role" | "job" | "company" };

const money = (v: number) => `£${Math.round(v).toLocaleString("en-GB")}`;
const KIND_WORDS: Record<TrailKind, [string, string]> = {
  work: ["payment for work", "payments for work"],
  money: ["donation or support", "donations or support"],
  gift: ["gift, visit or hospitality", "gifts, visits or hospitality"],
  contract: ["public contract", "public contracts"],
  contact: ["contact as a minister", "contacts as a minister"],
  declared: ["other interest or record", "other interests or records"],
};
/** e.g. ["14 payments for work, £373,130", "2 gifts, visits or hospitality, £25,000"] */
function summariseKinds(all: TrailEvent[]) {
  const out: string[] = [];
  const older = all.filter((e) => e.archived).length;
  const evs = all.filter((e) => !e.archived);
  for (const k of Object.keys(KIND_WORDS) as TrailKind[]) {
    const list = evs.filter((e) => e.kind === k);
    if (!list.length) continue;
    const total = list.reduce((a, e) => a + (e.amount ?? 0), 0);
    out.push(`${list.length} ${KIND_WORDS[k][list.length === 1 ? 0 : 1]}${total ? `, ${money(total)}` : ""}`);
  }
  if (older) out.push(`${older} older register ${older === 1 ? "entry" : "entries"}`);
  return out;
}

export const KIND_SQL = sql`case
  when r.record_type = 'donation' or i.interest_type in ('Donations and other support (including loans) for activities as an MP', 'NI Assembly interest: Donations and other support') then 'money'
  when r.record_type = 'contract' then 'contract'
  when r.record_type = 'meeting' or s.name like 'Ministers'' gifts%' or i.interest_type like 'Ministerial%' then 'contact'
  when i.interest_type in ('Employment and earnings', 'Lords interest: Remunerated employment etc.', 'Scottish Parliament interest: Remuneration and related undertaking', 'NI Assembly interest: Employment and Earnings') then 'work'
  when r.record_type = 'travel' or i.interest_type ilike '%gift%' or i.interest_type ilike '%visit%' or i.interest_type ilike '%hospitality%' or i.interest_type = 'Lords interest: Sponsorship' then 'gift'
  else 'declared' end`;

async function eventsFor(where: ReturnType<typeof sql>, limit = 2000) {
  const rows = await db.execute(sql`
    select r.id, r.date, r.title, r.amount, r.directness::text as directness, ${KIND_SQL} as kind,
      r.person_id, p.name as p_name, p.slug as p_slug,
      r.organisation_id, o.name as o_name, o.slug as o_slug,
      r.recipient_organisation_id, ro.name as ro_name, ro.slug as ro_slug,
      r.appg_id, a.name as a_name, a.slug as a_slug
    from records r
    join sources s on s.id = r.source_id
    left join interest_details i on i.record_id = r.id
    left join people p on p.id = r.person_id
    left join organisations o on o.id = r.organisation_id
    left join organisations ro on ro.id = r.recipient_organisation_id
    left join appgs a on a.id = r.appg_id
    where r.is_active and (${where})
    order by r.date desc nulls last
    limit ${limit}`);
  return rows.rows as any[];
}

const personRef = (r: any): Ref | null => (r.person_id ? { type: "person", id: Number(r.person_id), name: r.p_name, slug: r.p_slug } : null);
const orgRef = (r: any): Ref | null => (r.organisation_id ? { type: "organisation", id: Number(r.organisation_id), name: r.o_name, slug: r.o_slug } : null);
const recRef = (r: any): Ref | null =>
  r.recipient_organisation_id ? { type: "organisation", id: Number(r.recipient_organisation_id), name: r.ro_name, slug: r.ro_slug } : null;
const appgRef = (r: any): Ref | null => (r.appg_id ? { type: "appg", id: Number(r.appg_id), name: r.a_name, slug: r.a_slug } : null);

async function currentRoles(personIds: number[]) {
  if (!personIds.length) return new Map<number, string[]>();
  const r = await db.execute(sql`
    select person_id, title from person_roles
    where end_date is null and role_kind in ('government_post', 'opposition_post', 'other_post')
      and person_id in (${sql.join(personIds.map((x) => sql`${x}`), sql`, `)})
    order by start_date desc nulls last`);
  const m = new Map<number, string[]>();
  for (const x of r.rows as any[]) {
    if (!m.has(x.person_id)) m.set(x.person_id, []);
    if (m.get(x.person_id)!.length < 3) m.get(x.person_id)!.push(x.title);
  }
  return m;
}

type Tally = { ref: Ref; count: number; total: number; first: string | null; last: string | null; roles?: string[] };
function tally(list: { ref: Ref | null; e: TrailEvent }[]) {
  const m = new Map<string, Tally>();
  for (const { ref, e } of list) {
    if (!ref) continue;
    const k = `${ref.type}:${ref.id}`;
    if (!m.has(k)) m.set(k, { ref, count: 0, total: 0, first: null, last: null });
    const t = m.get(k)!;
    t.count++;
    t.total += e.amount ?? 0;
    if (e.date && (!t.first || e.date < t.first)) t.first = e.date;
    if (e.date && (!t.last || e.date > t.last)) t.last = e.date;
  }
  return [...m.values()].sort((a, b) => a.ref.name.localeCompare(b.ref.name));
}

// ---------- money trail ----------

export async function getTrail(type: "person" | "organisation", slug: string) {
  const table = type === "person" ? sql`people` : sql`organisations`;
  const found = (await db.execute(sql`select id, name, slug from ${table} where slug = ${slug} limit 1`)).rows[0] as any;
  if (!found) return null;
  const focus: Ref = { type, id: Number(found.id), name: found.name, slug: found.slug };
  const lanes: TrailLane[] = [{ key: `${type}:${focus.id}`, ref: focus, relation: type === "person" ? "This person" : "This organisation" }];
  const events: TrailEvent[] = [];
  const steps: { title: string; items: Tally[]; note?: string }[] = [];
  let ownership: OwnershipGroup[] = [];
  let laneNote: string | null = null;
  const spans: TrailSpan[] = [];

  const toEvent = (r: any, lane: string, other: Ref | null): TrailEvent => ({
    recordId: Number(r.id),
    date: iso(r.date),
    kind: r.kind,
    lane,
    title: String(r.title ?? ""),
    amount: n(r.amount),
    other,
    inferred: r.directness === "inferred",
  });

  if (type === "organisation") {
    ownership = await getOwnershipFor(focus.id);
    const related = new Map<number, { ref: Ref; relation: string }>();
    for (const g of ownership) {
      const how = g.kind === "parent" ? `Same parent company: ${g.name}` : g.kind === "director" ? `Shares a director` : `Same person with significant control (matched by name and birth date)`;
      if (g.parentOrg && g.parentOrg.id !== focus.id) related.set(g.parentOrg.id, { ref: { type: "organisation", ...g.parentOrg }, relation: "Parent company" });
      for (const c of g.companies) if (c.org.id !== focus.id && !related.has(c.org.id)) related.set(c.org.id, { ref: { type: "organisation", ...c.org }, relation: how });
    }
    const rel = [...related.values()].sort((a, b) => a.ref.name.localeCompare(b.ref.name));
    if (rel.length > 11) laneNote = `${rel.length} related companies; the first 11 A to Z are drawn.`;
    for (const x of rel.slice(0, 11)) lanes.push({ key: `organisation:${x.ref.id}`, ref: x.ref, relation: x.relation });
    const ids = lanes.map((l) => l.ref.id);
    const idList = sql.join(ids.map((x) => sql`${x}`), sql`, `);
    const rows = await eventsFor(sql`r.organisation_id in (${idList}) or r.recipient_organisation_id in (${idList})`);
    const given: { ref: Ref | null; e: TrailEvent }[] = [];
    const contractsFrom: { ref: Ref | null; e: TrailEvent }[] = [];
    const contact: { ref: Ref | null; e: TrailEvent }[] = [];
    const declaredBy: { ref: Ref | null; e: TrailEvent }[] = [];
    for (const r of rows) {
      const laneOrg = ids.includes(Number(r.organisation_id)) ? Number(r.organisation_id) : Number(r.recipient_organisation_id);
      const asGiver = laneOrg === Number(r.organisation_id);
      const other = asGiver ? (personRef(r) ?? recRef(r) ?? appgRef(r)) : (orgRef(r) ?? personRef(r));
      const e = toEvent(r, `organisation:${laneOrg}`, other);
      events.push(e);
      if (e.kind === "money" && asGiver) given.push({ ref: other, e });
      else if (e.kind === "contract") contractsFrom.push({ ref: recRef(r), e });
      else if (e.kind === "contact") contact.push({ ref: personRef(r), e });
      else if (e.kind === "declared") declaredBy.push({ ref: personRef(r), e });
    }
    const gaveTo = tally(given);
    const roles = await currentRoles(gaveTo.filter((t) => t.ref.type === "person").map((t) => t.ref.id));
    for (const t of gaveTo) if (t.ref.type === "person") t.roles = roles.get(t.ref.id);
    steps.push({ title: "Donations and support went to", items: gaveTo });
    steps.push({ title: "Public contracts were awarded by", items: tally(contractsFrom) });
    steps.push({ title: "Ministers who recorded contact (meetings, gifts or hospitality)", items: tally(contact) });
    steps.push({ title: "People who declared an interest naming it", items: tally(declaredBy) });
  } else {
    const rows = await eventsFor(sql`r.person_id = ${focus.id}`);
    // Payments declared for paid work (the register lists each one under the job it belongs to).
    let payRows: any[] = [];
    try {
      payRows = (
        await db.execute(sql`
          select r.id as record_id, j.payer_name, j.job_title, j.payment_kind, j.received_date, j.start_date, j.end_date, j.value, j.regularity
          from second_job_payments j
          join records r on r.external_id = j.parent_interest_id::text and r.external_id_type = 'rmfi_interest_id'
          where j.person_id = ${focus.id}
          order by j.received_date nulls last, j.start_date nulls last`)
      ).rows as any[];
    } catch {
      // second jobs table not created yet
    }
    // Older register entries (2000 onwards) that are no longer on the current register.
    const archRows = (await hasArchivedInterests())
      ? ((
          await db.execute(sql`
            select a.id, a.first_seen, a.kind, a.category, a.text, a.amount, a.organisation_id, o.name as o_name, o.slug as o_slug
            from archived_interests a left join organisations o on o.id = a.organisation_id
            where a.person_id = ${focus.id}`)
        ).rows as any[])
      : [];
    const rowById = new Map(rows.map((r) => [Number(r.id), r]));
    payRows = payRows.filter((p) => rowById.has(Number(p.record_id)));
    const fromOrgs: { ref: Ref | null; e: TrailEvent }[] = [];
    const contact: { ref: Ref | null; e: TrailEvent }[] = [];
    const orgStats = new Map<number, { ref: Ref; n: number; total: number }>();
    const stat = (ref: Ref) => {
      if (!orgStats.has(ref.id)) orgStats.set(ref.id, { ref, n: 0, total: 0 });
      return orgStats.get(ref.id)!;
    };
    for (const r of rows)
      for (const ref of [orgRef(r), recRef(r)])
        if (ref) {
          stat(ref).n++;
          stat(ref).total += n(r.amount) ?? 0;
        }
    for (const p of payRows) {
      const r = rowById.get(Number(p.record_id));
      const ref = orgRef(r) ?? recRef(r);
      if (ref && p.payment_kind === "Ad hoc") stat(ref).total += n(p.value) ?? 0;
    }
    // Older entries count towards which organisations get a row, but their amounts are not added up
    // (the same arrangement is often re-entered in each edition of the register).
    for (const a of archRows) if (a.organisation_id) stat(orgRef(a)!).n++;
    // Each organisation gets its own row, up to MAX_ROWS: those with the most money in their records first, then the most records.
    const MAX_ROWS = 12;
    const linkedAll = [...orgStats.values()].sort((x, y) => y.total - x.total || y.n - x.n || x.ref.name.localeCompare(y.ref.name));
    const chosen = linkedAll.slice(0, MAX_ROWS);
    const chosenIds = new Set(chosen.map((c) => c.ref.id));
    const laneOf = (r: any) => {
      const laneOrg = [Number(r.organisation_id), Number(r.recipient_organisation_id)].find((x) => chosenIds.has(x));
      return laneOrg ? `organisation:${laneOrg}` : `person:${focus.id}`;
    };
    // A job with dated payments is drawn as its payments, not as the one declaration.
    const paidRecords = new Set(payRows.filter((p) => p.payment_kind === "Ad hoc" && p.received_date).map((p) => Number(p.record_id)));
    for (const r of rows) {
      const other = orgRef(r) ?? recRef(r) ?? appgRef(r);
      const e = toEvent(r, laneOf(r), other);
      if (paidRecords.has(e.recordId)) continue;
      events.push(e);
      if (e.kind !== "contact" && e.kind !== "contract") fromOrgs.push({ ref: orgRef(r), e });
      if (e.kind === "contact") contact.push({ ref: other, e });
    }
    for (const p of payRows) {
      const r = rowById.get(Number(p.record_id));
      const lane = laneOf(r);
      const payer = String(p.payer_name || "payer not named");
      const job = p.job_title ? ` (${p.job_title})` : "";
      if (p.payment_kind === "Ad hoc" && p.received_date) {
        const e: TrailEvent = {
          recordId: Number(p.record_id),
          date: iso(p.received_date),
          kind: "work",
          lane,
          title: `Payment for work from ${payer}${job}`,
          amount: n(p.value),
          other: orgRef(r) ?? recRef(r),
          inferred: r.directness === "inferred",
        };
        events.push(e);
        fromOrgs.push({ ref: orgRef(r), e });
      } else if (p.payment_kind === "Ongoing" && p.start_date) {
        const pay = p.value ? `, ${money(Number(p.value))}${p.regularity ? ` ${String(p.regularity).toLowerCase()}` : ""}` : "";
        spans.push({ lane, label: `Regular paid work: ${payer}${job}${pay}`, start: iso(p.start_date)!, end: iso(p.end_date), kind: "job" });
      }
    }
    for (const a of archRows) {
      const org = orgRef(a);
      const lane = org && chosenIds.has(org.id) ? `organisation:${org.id}` : `person:${focus.id}`;
      const said = a.amount != null ? ` (the entry states £${Number(a.amount).toLocaleString("en-GB")})` : "";
      const text = String(a.text);
      const e: TrailEvent = {
        recordId: Number(a.id),
        date: iso(a.first_seen),
        kind: a.kind as TrailKind,
        lane,
        title: `Older register entry, ${String(a.category).toLowerCase()}: ${text.length > 220 ? text.slice(0, 219) + "…" : text}${said}`,
        amount: null,
        other: org,
        inferred: !!org,
        archived: true,
      };
      events.push(e);
      if (e.kind !== "contact" && e.kind !== "contract") fromOrgs.push({ ref: org, e });
    }
    const roleRows = await db.execute(sql`
      select title, role_kind, start_date, end_date from person_roles
      where person_id = ${focus.id} and start_date is not null
        and role_kind in ('government_post', 'opposition_post', 'other_post', 'committee_membership')
      order by start_date`);
    for (const r of roleRows.rows as any[])
      spans.push({ lane: `person:${focus.id}`, label: String(r.title), start: iso(r.start_date)!, end: iso(r.end_date), kind: "role" });
    const roles = (await currentRoles([focus.id])).get(focus.id) ?? [];
    if (roles.length) steps.push({ title: "Parliament lists them as", items: [], note: roles.join("; ") });
    steps.push({ title: "Organisations in their donation and interest records", items: tally(fromOrgs) });
    steps.push({ title: "Contact recorded as a minister (meetings, gifts or hospitality)", items: tally(contact) });

    if (linkedAll.length > MAX_ROWS)
      laneNote = `${linkedAll.length} organisations appear in their records. The ${MAX_ROWS} with the most money in those records (then the most records) have a row each; records naming the others are in the top row.`;
    for (const c of chosen) lanes.push({ key: `organisation:${c.ref.id}`, ref: c.ref, relation: "" });
    if (chosen.length) {
      const idList = sql.join(chosen.map((c) => sql`${c.ref.id}`), sql`, `);
      const orgRows = await eventsFor(
        sql`r.organisation_id in (${idList}) and (r.person_id is distinct from ${focus.id}) and (r.record_type in ('donation', 'contract') or i.interest_type = 'Donations and other support (including loans) for activities as an MP')`,
        1500,
      );
      const elseGiven: { ref: Ref | null; e: TrailEvent }[] = [];
      const contracts: { ref: Ref | null; e: TrailEvent }[] = [];
      for (const r of orgRows) {
        const other = r.kind === "contract" ? recRef(r) : (personRef(r) ?? recRef(r));
        const e = { ...toEvent(r, `organisation:${r.organisation_id}`, other), context: true };
        events.push(e);
        if (e.kind === "contract") contracts.push({ ref: recRef(r), e });
        else elseGiven.push({ ref: other, e });
      }
      steps.push({ title: "Those organisations also gave to", items: tally(elseGiven) });
      steps.push({ title: "Those organisations hold public contracts from", items: tally(contracts) });
      for (const c of chosen) ownership.push(...(await getOwnershipFor(c.ref.id)));
    }
    // Plain words for each row: what their records with it are, how many, and the amounts given.
    for (const l of lanes) {
      const own = events.filter((e) => e.lane === l.key && !e.context);
      const others = events.filter((e) => e.lane === l.key && e.context).length;
      const parts = summariseKinds(own);
      if (l.key === lanes[0].key) {
        l.relation = parts.length ? `Records not naming a row below: ${parts.join("; ")}` : "Posts and committees";
      } else {
        if (!parts.length && spans.some((sp) => sp.lane === l.key)) parts.push("regular paid work");
        l.relation = parts.join("; ") + (others ? `; and ${others} of its own records with others (outlined)` : "");
      }
    }
    // Rows in order of their first record or period, so the picture reads left to right, top to bottom.
    const firstOf = (key: string) =>
      [...events.filter((e) => e.lane === key && !e.context && e.date).map((e) => e.date!), ...spans.filter((sp) => sp.lane === key).map((sp) => sp.start)].sort()[0] ?? "9999";
    const rest = lanes.slice(1).sort((x, y) => firstOf(x.key).localeCompare(firstOf(y.key)) || x.ref.name.localeCompare(y.ref.name));
    lanes.splice(1, lanes.length - 1, ...rest);
  }
  if (type === "organisation") {
    const laneKeys = new Set(lanes.map((l) => l.key));
    for (const g of ownership)
      for (const c of g.companies) {
        const lane = `organisation:${c.org.id}`;
        if (!laneKeys.has(lane) || !c.from) continue;
        const who = g.kind === "director" ? g.people.join("; ") : g.name;
        const what = g.kind === "parent" ? "Controlled by" : g.kind === "director" ? "Director" : "Person with significant control";
        spans.push({ lane, label: `${what}: ${who}`, start: c.from, end: c.to, kind: "company" });
      }
  }
  const seen = new Set<string>();
  ownership = ownership.filter((g) => {
    const k = `${g.kind}|${g.key}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { focus, lanes, laneNote, events, spans, steps: steps.filter((s) => s.items.length || s.note), ownership };
}

// ---------- industries (Companies House industry codes) ----------

const SECTIONS: [string, number, number, string][] = [
  ["A", 1, 3, "Agriculture, forestry and fishing"],
  ["B", 5, 9, "Mining and quarrying"],
  ["C", 10, 33, "Manufacturing"],
  ["D", 35, 35, "Electricity, gas and air conditioning supply"],
  ["E", 36, 39, "Water, sewerage and waste"],
  ["F", 41, 43, "Construction"],
  ["G", 45, 47, "Wholesale and retail trade"],
  ["H", 49, 53, "Transport and storage"],
  ["I", 55, 56, "Accommodation and food"],
  ["J", 58, 63, "Information and communication"],
  ["K", 64, 66, "Finance and insurance"],
  ["L", 68, 68, "Real estate"],
  ["M", 69, 75, "Professional, scientific and technical"],
  ["N", 77, 82, "Administrative and support services"],
  ["O", 84, 84, "Public administration and defence"],
  ["P", 85, 85, "Education"],
  ["Q", 86, 88, "Health and social work"],
  ["R", 90, 93, "Arts, entertainment and recreation"],
  ["S", 94, 96, "Other services (including membership organisations)"],
  ["T", 97, 98, "Households as employers"],
  ["U", 99, 99, "Extraterritorial organisations"],
];
export function industryOf(sic: string | null | undefined) {
  if (!sic) return null;
  if (sic === "99999") return { code: "X", name: "Dormant company" };
  if (sic === "74990") return { code: "Y", name: "Non-trading company" };
  const div = Number(sic.slice(0, 2));
  const s = SECTIONS.find(([, a, b]) => div >= a && div <= b);
  return s ? { code: s[0], name: s[3] } : null;
}

export async function getIndustries() {
  const donations = await db.execute(sql`
    with d as (
      select r.id, r.date, r.amount, r.organisation_id,
        (case when jsonb_typeof(s.raw_data::jsonb) = 'string' then (s.raw_data::jsonb #>> '{}')::jsonb else s.raw_data::jsonb end) as raw
      from records r join source_records_raw s on s.id = r.raw_source_row_id
      where r.record_type = 'donation' and r.is_active and r.organisation_id is not null)
    select d.organisation_id, c.profile_json -> 'sic_codes' ->> 0 as sic, extract(year from d.date)::int as year,
      coalesce(d.raw ->> 'RegulatedEntityName', 'Not given') as recipient, coalesce(d.raw ->> 'RegulatedEntityType', '') as recipient_type,
      count(*)::int as n, coalesce(sum(d.amount), 0)::float as total
    from d join organisations o on o.id = d.organisation_id
    left join ch_company_cache c on upper(c.company_number) = upper(o.companies_house_id)
    group by 1, 2, 3, 4, 5`);
  const contracts = await db.execute(sql`
    select r.organisation_id, c.profile_json -> 'sic_codes' ->> 0 as sic, extract(year from r.date)::int as year, coalesce(b.name, 'Not given') as buyer,
      count(*)::int as n, coalesce(sum(r.amount), 0)::float as total
    from records r join organisations o on o.id = r.organisation_id
    left join organisations b on b.id = r.recipient_organisation_id
    left join ch_company_cache c on upper(c.company_number) = upper(o.companies_house_id)
    where r.record_type = 'contract' and r.is_active
    group by 1, 2, 3, 4`);
  const shape = (rows: any[], who: string) => {
    const companies = new Set<number>();
    const withIndustry = new Set<number>();
    const out: { industry: string; code: string; who: string; whoType?: string; year: number | null; count: number; total: number }[] = [];
    for (const r of rows) {
      companies.add(Number(r.organisation_id));
      const ind = industryOf(r.sic);
      if (ind) withIndustry.add(Number(r.organisation_id));
      out.push({
        industry: ind?.name ?? "Industry not known",
        code: ind?.code ?? "?",
        who: r[who],
        whoType: r.recipient_type || undefined,
        year: r.year == null ? null : Number(r.year),
        count: Number(r.n),
        total: Number(r.total),
      });
    }
    return { rows: out, companies: companies.size, withIndustry: withIndustry.size };
  };
  return { donations: shape(donations.rows as any[], "recipient"), contracts: shape(contracts.rows as any[], "buyer") };
}

// ---------- second jobs ----------

export async function getSecondJobs(personSlug?: string) {
  const rows = await db.execute(sql`
    select j.*, p.name as person_name, p.slug as person_slug, p.party
    from second_job_payments j left join people p on p.id = j.person_id
    ${personSlug ? sql`where p.slug = ${personSlug}` : sql``}
    order by coalesce(p.name, j.member_name), j.parent_interest_id, coalesce(j.received_date, j.start_date) desc nulls last`);
  type Pay = { id: number; kind: string; date: string | null; start: string | null; end: string | null; regularity: string | null; value: number | null; hours: number | null; hoursPeriod: string | null; hoursDetails: string | null; paymentType: string | null; description: string | null; donated: boolean | null };
  type Job = { id: number; payer: string | null; business: string | null; title: string | null; payments: Pay[] };
  const people = new Map<string, { name: string; slug: string | null; party: string | null; jobs: Map<number, Job>; adHocTotal: number; adHocHours: number; ongoing: number }>();
  for (const r of rows.rows as any[]) {
    const key = r.person_slug ?? `m${r.parliament_member_id}`;
    if (!people.has(key)) people.set(key, { name: r.person_name ?? r.member_name, slug: r.person_slug, party: r.party, jobs: new Map(), adHocTotal: 0, adHocHours: 0, ongoing: 0 });
    const p = people.get(key)!;
    if (!p.jobs.has(r.parent_interest_id)) p.jobs.set(r.parent_interest_id, { id: r.parent_interest_id, payer: r.payer_name, business: r.payer_business, title: r.job_title, payments: [] });
    const pay: Pay = {
      id: r.interest_id,
      kind: r.payment_kind,
      date: iso(r.received_date),
      start: iso(r.start_date),
      end: iso(r.end_date),
      regularity: r.regularity,
      value: n(r.value),
      hours: n(r.hours),
      hoursPeriod: r.hours_period,
      hoursDetails: r.hours_details,
      paymentType: r.payment_type,
      description: r.payment_description,
      donated: r.donated,
    };
    p.jobs.get(r.parent_interest_id)!.payments.push(pay);
    if (pay.kind === "Ad hoc") {
      p.adHocTotal += pay.value ?? 0;
      p.adHocHours += pay.hours ?? 0;
    } else p.ongoing++;
  }
  return [...people.values()].map((p) => ({ ...p, jobs: [...p.jobs.values()].sort((a, b) => (a.payer ?? "").localeCompare(b.payer ?? "")) }));
}

/** Donor groups used in "donations over time". Public funds are kept apart: they are state money, not gifts. */
export const DONOR_GROUPS = ["People", "Companies", "Trade unions", "Public funds", "Other donors"] as const;
export type DonorGroup = (typeof DONOR_GROUPS)[number];

export type MoneyOverTime = {
  parties: { name: string; slug: string | null; total: number; count: number; quarters: { q: string; groups: Partial<Record<DonorGroup, { amount: number; count: number }>> }[] }[];
  firstQuarter: string | null;
  lastQuarter: string | null;
  otherRecipients: { count: number; amount: number };
};

let motCache: { at: number; data: MoneyOverTime } | null = null;

/** Donations reported to the Electoral Commission, per party, per quarter, split by donor type. */
export async function getMoneyOverTime(): Promise<MoneyOverTime> {
  if (motCache && Date.now() - motCache.at < 10 * 60_000) return motCache.data;
  const rows = await db.execute(sql`
    select o.name, o.slug, to_char(date_trunc('quarter', r.date), 'YYYY-MM-DD') as q,
      case when d.donor_type = 'Individual' then 'People'
           when d.donor_type in ('Company', 'Limited Liability Partnership') then 'Companies'
           when d.donor_type = 'Trade Union' then 'Trade unions'
           when d.donor_type = 'Public Fund' then 'Public funds'
           else 'Other donors' end as grp,
      sum(r.amount)::float8 as amount, count(*)::int as n
    from records r
    join donation_details d on d.record_id = r.id
    join organisations o on o.id = r.recipient_organisation_id
    where r.record_type = 'donation' and r.date is not null and r.amount is not null
      and r.review_status in ('auto_ingested', 'human_checked', 'corrected')
      and o.org_type ilike '%political party%'
    group by 1, 2, 3, 4`);
  const other = await db.execute(sql`
    select count(*)::int as n, coalesce(sum(r.amount), 0)::float8 as amount
    from records r left join organisations o on o.id = r.recipient_organisation_id
    where r.record_type = 'donation' and r.review_status in ('auto_ingested', 'human_checked', 'corrected')
      and (o.id is null or coalesce(o.org_type, '') not ilike '%political party%')`);
  const byParty = new Map<string, MoneyOverTime["parties"][number]>();
  let first: string | null = null;
  let last: string | null = null;
  for (const r of rows.rows as any[]) {
    const key = `${r.name}|${r.slug}`;
    let p = byParty.get(key);
    if (!p) byParty.set(key, (p = { name: String(r.name), slug: r.slug ?? null, total: 0, count: 0, quarters: [] }));
    let q = p.quarters.find((x) => x.q === r.q);
    if (!q) p.quarters.push((q = { q: String(r.q), groups: {} }));
    q.groups[r.grp as DonorGroup] = { amount: Number(r.amount), count: Number(r.n) };
    p.total += Number(r.amount);
    p.count += Number(r.n);
    if (!first || r.q < first) first = r.q;
    if (!last || r.q > last) last = r.q;
  }
  const parties = [...byParty.values()].sort((a, b) => a.name.localeCompare(b.name));
  for (const p of parties) p.quarters.sort((a, b) => a.q.localeCompare(b.q));
  const o = other.rows[0] as any;
  const data: MoneyOverTime = { parties, firstQuarter: first, lastQuarter: last, otherRecipients: { count: Number(o?.n ?? 0), amount: Number(o?.amount ?? 0) } };
  motCache = { at: Date.now(), data };
  return data;
}
