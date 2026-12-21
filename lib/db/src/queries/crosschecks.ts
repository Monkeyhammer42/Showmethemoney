import { db } from "../index";
import { sql } from "drizzle-orm";
import { getAllDepartmentItems, type DepartmentItem } from "./departments";

/**
 * Cross-checks: published records from different registers put side by side.
 * Each check only lines up facts and dates from the records. None of them scores,
 * ranks or draws a conclusion; every row links to the records behind it.
 */

type Named = { id: number; name: string; slug: string };
const ACTIVE = sql`r.review_status in ('auto_ingested', 'human_checked', 'corrected')`;

function iso(d: unknown) {
  if (!d) return null;
  const x = d instanceof Date ? d : new Date(String(d));
  return Number.isNaN(x.getTime()) ? null : x.toISOString().slice(0, 10);
}
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\b(ltd|limited|plc|llp|inc|uk|group|the)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);

let cache = new Map<string, { at: number; value: unknown }>();
const TTL = 10 * 60 * 1000;
async function cached<T>(key: string, f: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value as T;
  const value = await f();
  cache.set(key, { at: Date.now(), value });
  return value;
}

// ---------- 1. Donors that are also suppliers ----------

export async function donorsAlsoSuppliers() {
  return cached("donors-suppliers", async () => {
    const rows = await db.execute(sql`
      select r.id, r.record_type::text as t, r.date, r.amount, r.directness::text as directness, r.created_at,
             o.id as org_id, o.name as org_name, o.slug as org_slug,
             coalesce(ro.name, p.name) as other_name, coalesce(ro.slug, p.slug) as other_slug,
             case when ro.id is not null then 'organisation' when p.id is not null then 'person' end as other_type
      from records r
      join organisations o on o.id = r.organisation_id
      left join interest_details i on i.record_id = r.id
      left join organisations ro on ro.id = r.recipient_organisation_id
      left join people p on p.id = r.person_id
      where ${ACTIVE} and (
        r.record_type = 'contract' or r.record_type = 'donation'
        or i.interest_type = 'Donations and other support (including loans) for activities as an MP')
        and o.id in (
          select organisation_id from records where record_type = 'contract' and organisation_id is not null
          intersect
          select r2.organisation_id from records r2 left join interest_details i2 on i2.record_id = r2.id
          where r2.organisation_id is not null and (r2.record_type = 'donation'
            or i2.interest_type = 'Donations and other support (including loans) for activities as an MP'))`);
    type Side = {
      name: string;
      slug: string | null;
      type: string | null;
      count: number;
      amount: number;
      first: string | null;
      last: string | null;
      recordIds: number[];
      inferred: boolean;
      /** When the newest record behind this line was first added to the site. */
      added: string | null;
      /** Electoral Commission donation records among them (the donor is then matched by the Commission's own IDs). */
      fromRegister: boolean;
      /** The date of each record (up to 300), for the small date chart. */
      dates: string[];
    };
    const orgs = new Map<number, { org: Named; donations: Map<string, Side>; contracts: Map<string, Side> }>();
    for (const r of rows.rows as any[]) {
      if (!orgs.has(r.org_id)) orgs.set(r.org_id, { org: { id: r.org_id, name: r.org_name, slug: r.org_slug }, donations: new Map(), contracts: new Map() });
      const o = orgs.get(r.org_id)!;
      const side = r.t === "contract" ? o.contracts : o.donations;
      const k = String(r.other_name ?? "Not named");
      if (!side.has(k)) side.set(k, { name: k, slug: r.other_slug ?? null, type: r.other_type ?? null, count: 0, amount: 0, first: null, last: null, recordIds: [], inferred: true, added: null, fromRegister: false, dates: [] });
      const s = side.get(k)!;
      const d = iso(r.date);
      s.count++;
      s.amount += r.amount == null ? 0 : Number(r.amount);
      if (d && (!s.first || d < s.first)) s.first = d;
      if (d && (!s.last || d > s.last)) s.last = d;
      if (s.recordIds.length < 5) s.recordIds.push(Number(r.id));
      if (d && s.dates.length < 300) s.dates.push(d);
      if (r.directness !== "inferred") s.inferred = false;
      if (r.t === "donation") s.fromRegister = true;
      const at = r.created_at ? new Date(r.created_at).toISOString() : null;
      if (at && (!s.added || at > s.added)) s.added = at;
    }
    return [...orgs.values()]
      .map((o) => ({ org: o.org, donations: [...o.donations.values()].sort(byName), contracts: [...o.contracts.values()].sort(byName) }))
      .sort((a, b) => a.org.name.localeCompare(b.org.name));
  });
}

// ---------- 2 and 6. Same organisation in more than one list for one department ----------

type OrgLists = { name: string; org: DepartmentItem["organisation"]; byName: boolean; meetings: DepartmentItem[]; hospitality: DepartmentItem[]; gifts: DepartmentItem[]; contracts: DepartmentItem[] };

async function departmentOverlaps() {
  return cached("dept-overlaps", async () => {
    const out: { slug: string; name: string; orgs: OrgLists[] }[] = [];
    for (const d of await getAllDepartmentItems()) {
      // Contracts carry an organisation page; meetings and hospitality often only a written name.
      const idByName = new Map<string, NonNullable<DepartmentItem["organisation"]>>();
      for (const i of d.items) if (i.organisation) idByName.set(norm(i.organisation.name), i.organisation);
      const lists = new Map<string, OrgLists>();
      for (const i of d.items) {
        const written = i.otherText ? norm(i.otherText) : "";
        const org = i.organisation ?? (written ? idByName.get(written) ?? null : null);
        const key = org ? `o${org.id}` : written ? `t${written}` : "";
        if (!key) continue;
        if (!lists.has(key)) lists.set(key, { name: org?.name ?? i.otherText!, org, byName: false, meetings: [], hospitality: [], gifts: [], contracts: [] });
        const l = lists.get(key)!;
        if (!i.organisation && org) l.byName = true;
        (i.kind === "meeting" ? l.meetings : i.kind === "hospitality" ? l.hospitality : i.kind === "gift" ? l.gifts : l.contracts).push(i);
      }
      out.push({ slug: d.slug, name: d.name, orgs: [...lists.values()] });
    }
    return out;
  });
}

const dated = (list: DepartmentItem[]) => [...list].sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));

export async function meetingsAndContracts() {
  const all = await departmentOverlaps();
  return all
    .map((d) => ({
      slug: d.slug,
      name: d.name,
      orgs: d.orgs
        .filter((o) => o.meetings.length && o.contracts.length)
        .map((o) => ({ name: o.name, org: o.org, byName: o.byName, meetings: dated(o.meetings), contracts: dated(o.contracts) }))
        .sort(byName),
    }))
    .filter((d) => d.orgs.length);
}

export async function giftsAndMeetings() {
  const all = await departmentOverlaps();
  return all
    .map((d) => ({
      slug: d.slug,
      name: d.name,
      orgs: d.orgs
        .filter((o) => (o.gifts.length || o.hospitality.length) && o.meetings.length)
        .map((o) => ({ name: o.name, org: o.org, byName: o.byName, meetings: dated(o.meetings), received: dated([...o.gifts, ...o.hospitality]) }))
        .sort(byName),
    }))
    .filter((d) => d.orgs.length);
}

// ---------- 3. Former ministers' new roles, and earlier records with the same organisation ----------

export async function revolvingDoor() {
  return cached("revolving", async () => {
    const appts = await db.execute(sql`
      select r.id, r.title, r.date, r.directness::text as directness, p.id as person_id, p.name as person_name, p.slug as person_slug,
             o.id as org_id, o.name as org_name, o.slug as org_slug
      from records r join people p on p.id = r.person_id left join organisations o on o.id = r.organisation_id
      where r.record_type = 'business_appointment' and ${ACTIVE}`);
    const depts = await getAllDepartmentItems();
    const contractsByOrg = new Map<number, (DepartmentItem & { department: string })[]>();
    const ministerItems = new Map<string, (DepartmentItem & { department: string })[]>();
    for (const d of depts)
      for (const i of d.items) {
        const it = { ...i, department: d.name };
        if (i.kind === "contract" && i.organisation) {
          if (!contractsByOrg.has(i.organisation.id)) contractsByOrg.set(i.organisation.id, []);
          contractsByOrg.get(i.organisation.id)!.push(it);
        }
        if (i.minister) {
          if (!ministerItems.has(i.minister.slug)) ministerItems.set(i.minister.slug, []);
          ministerItems.get(i.minister.slug)!.push(it);
        }
      }
    const out = [];
    let without = 0;
    for (const a of appts.rows as any[]) {
      // "Business appointment advice: Name – Role, Employer"
      const after = String(a.title ?? "").split(" – ").slice(1).join(" – ");
      const segs = after.split(",").map((s: string) => s.trim()).filter(Boolean);
      const role = segs.length > 1 ? segs.slice(0, -1).join(", ") : after;
      const employer: string | null = a.org_name ?? (segs.length > 1 ? segs[segs.length - 1] : null);
      if (!employer) {
        without++;
        continue;
      }
      const key = norm(employer);
      const earlier = (ministerItems.get(a.person_slug) ?? []).filter(
        (i) => (a.org_id && i.organisation?.id === a.org_id) || (i.otherText && norm(i.otherText) === key) || (i.organisation && norm(i.organisation.name) === key),
      );
      const contracts = a.org_id ? (contractsByOrg.get(a.org_id) ?? []) : [];
      if (!earlier.length && !contracts.length) {
        without++;
        continue;
      }
      out.push({
        recordId: Number(a.id),
        date: iso(a.date),
        person: { id: a.person_id, name: a.person_name, slug: a.person_slug },
        role,
        employer,
        org: a.org_id ? { id: a.org_id, name: a.org_name, slug: a.org_slug } : null,
        inferred: a.directness === "inferred",
        earlier: dated(earlier),
        contracts: dated(contracts),
      });
    }
    out.sort((x, y) => x.person.name.localeCompare(y.person.name) || (x.date ?? "").localeCompare(y.date ?? ""));
    return { items: out, withoutMatches: without };
  });
}

// ---------- 4. MPs' interests registered more than 28 days after the date given ----------

export async function lateRegistrations() {
  return cached("late", async () => {
    const rows = await db.execute(sql`
      with x as (
        select r.id, p.id as person_id, p.name as person_name, p.slug as person_slug, i.interest_type, r.amount, r.title,
               (case when jsonb_typeof(s.raw_data::jsonb) = 'string' then (s.raw_data::jsonb #>> '{}')::jsonb else s.raw_data::jsonb end) as raw
        from records r
        join people p on p.id = r.person_id
        join interest_details i on i.record_id = r.id
        join source_records_raw s on s.id = r.raw_source_row_id
        join sources src on src.id = r.source_id
        where ${ACTIVE} and p.chamber = 'House of Commons' and src.name ilike '%Members%Financial Interests%'
      ),
      d as (
        select x.*, (raw ->> 'registrationDate')::date as registered,
          (select max(nullif(f ->> 'value', '')::date) from jsonb_array_elements(coalesce(raw -> 'fields', '[]'::jsonb)) f
            where f ->> 'name' in ('AcceptedDate', 'ReceivedDate', 'ReceivedEndDate', 'EndDate') and (f ->> 'value') ~ '^\\d{4}-\\d{2}-\\d{2}') as happened
        from x where raw ? 'registrationDate'
      )
      select id, person_id, person_name, person_slug, interest_type, amount, title, registered, happened, registered - happened as days
      from d where happened is not null and registered - happened > 28
        and (
          (interest_type in ('Gifts, benefits and hospitality from UK sources', 'Gifts and benefits from sources outside the UK') and amount > 300)
          or (interest_type = 'Donations and other support (including loans) for activities as an MP' and amount > 1500))
      order by person_name, registered`);
    const people = new Map<number, { person: Named; entries: { recordId: number; kind: string; title: string; amount: number | null; happened: string | null; registered: string | null; days: number }[] }>();
    for (const r of rows.rows as any[]) {
      if (!people.has(r.person_id)) people.set(r.person_id, { person: { id: r.person_id, name: r.person_name, slug: r.person_slug }, entries: [] });
      people.get(r.person_id)!.entries.push({
        recordId: Number(r.id),
        kind: String(r.interest_type),
        title: String(r.title ?? ""),
        amount: r.amount == null ? null : Number(r.amount),
        happened: iso(r.happened),
        registered: iso(r.registered),
        days: Number(r.days),
      });
    }
    return [...people.values()];
  });
}

// ---------- 5. Donations reported because smaller ones added up past the limit ----------

export async function aggregatedDonations() {
  return cached("aggregated", async () => {
    const rows = await db.execute(sql`
      with x as (
        select r.id, r.date, r.amount, o.id as org_id, o.name as org_name, o.slug as org_slug, dd.donor_name,
               (case when jsonb_typeof(s.raw_data::jsonb) = 'string' then (s.raw_data::jsonb #>> '{}')::jsonb else s.raw_data::jsonb end) as raw
        from records r
        join source_records_raw s on s.id = r.raw_source_row_id
        left join organisations o on o.id = r.organisation_id
        left join donation_details dd on dd.record_id = r.id
        where r.record_type = 'donation' and ${ACTIVE}
      )
      select id, date, amount, org_id, org_name, org_slug, coalesce(org_name, donor_name, raw ->> 'DonorName') as donor,
             raw ->> 'RegulatedEntityName' as recipient, raw ->> 'AccountingUnitName' as unit
      from x where raw ->> 'IsAggregation' = 'True'
      order by donor, recipient, date, id`);
    const groups = new Map<string, { donor: string; org: Named | null; recipient: string; unit: string | null; year: string; items: { recordId: number; date: string | null; amount: number | null }[]; total: number }>();
    for (const r of rows.rows as any[]) {
      const year = iso(r.date)?.slice(0, 4) ?? "No date";
      const k = `${r.donor}|${r.recipient}|${r.unit ?? ""}|${year}`;
      if (!groups.has(k))
        groups.set(k, { donor: r.donor ?? "Not named", org: r.org_id ? { id: r.org_id, name: r.org_name, slug: r.org_slug } : null, recipient: r.recipient ?? "Not named", unit: r.unit ?? null, year, items: [], total: 0 });
      const g = groups.get(k)!;
      g.items.push({ recordId: Number(r.id), date: iso(r.date), amount: r.amount == null ? null : Number(r.amount) });
      g.total += r.amount == null ? 0 : Number(r.amount);
    }
    return [...groups.values()].sort((a, b) => a.donor.localeCompare(b.donor) || a.recipient.localeCompare(b.recipient) || a.year.localeCompare(b.year));
  });
}

// ---------- 7. Quarters with no ministerial meetings in our data, per department ----------

export async function releaseGaps() {
  return cached("gaps", async () => {
    const now = new Date();
    const quarters: string[] = [];
    // The last 8 complete quarters; departments publish each quarter some months after it ends.
    let y = now.getUTCFullYear();
    let q = Math.floor(now.getUTCMonth() / 3); // current quarter index 0-3; start from the one before
    for (let i = 0; i < 8; i++) {
      q -= 1;
      if (q < 0) (q = 3), (y -= 1);
      quarters.unshift(`${y} Q${q + 1}`);
    }
    const qOf = (d: string) => `${d.slice(0, 4)} Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;
    const depts = (await getAllDepartmentItems()).map((d) => {
      const counts: Record<string, number> = Object.fromEntries(quarters.map((x) => [x, 0]));
      for (const i of d.items) if (i.kind === "meeting" && i.date && counts[qOf(i.date)] != null) counts[qOf(i.date)]++;
      return { slug: d.slug, name: d.name, counts, anyMeetings: d.items.some((i) => i.kind === "meeting") };
    });
    return { quarters, departments: depts.sort(byName) };
  });
}

// ---------- 9. MPs' spoken words that name an organisation they have records with ----------

export async function interestsAndSpeeches() {
  return cached("speeches", async () => {
    const m = await db.execute(sql`
      select m.person_id, p.name as person_name, p.slug as person_slug, m.organisation_id, o.name as org_name, o.slug as org_slug,
             m.contribution_ext_id, m.sitting_date, m.debate_title, m.debate_ext_id, m.excerpt, m.matched_name
      from speech_mentions m join people p on p.id = m.person_id join organisations o on o.id = m.organisation_id
      order by p.name, o.name, m.sitting_date desc`);
    if (!m.rows.length) return [];
    const recs = await db.execute(sql`
      select r.id, r.person_id, r.organisation_id, r.record_type::text as t, coalesce(i.interest_type, r.record_type::text) as kind, r.date, r.amount, r.directness::text as directness
      from records r left join interest_details i on i.record_id = r.id
      where ${ACTIVE} and (r.person_id, r.organisation_id) in (select distinct person_id, organisation_id from speech_mentions)
      order by r.date`);
    const recMap = new Map<string, { recordId: number; kind: string; date: string | null; amount: number | null; inferred: boolean }[]>();
    for (const r of recs.rows as any[]) {
      const k = `${r.person_id}|${r.organisation_id}`;
      if (!recMap.has(k)) recMap.set(k, []);
      recMap.get(k)!.push({ recordId: Number(r.id), kind: String(r.kind), date: iso(r.date), amount: r.amount == null ? null : Number(r.amount), inferred: r.directness === "inferred" });
    }
    type Pair = { org: Named; matchedName: string; records: NonNullable<ReturnType<typeof recMap.get>>; speeches: { id: string; date: string | null; debate: string | null; debateId: string | null; excerpt: string | null }[] };
    const people = new Map<number, { person: Named; orgs: Map<number, Pair> }>();
    for (const r of m.rows as any[]) {
      if (!people.has(r.person_id)) people.set(r.person_id, { person: { id: r.person_id, name: r.person_name, slug: r.person_slug }, orgs: new Map() });
      const pp = people.get(r.person_id)!;
      if (!pp.orgs.has(r.organisation_id))
        pp.orgs.set(r.organisation_id, { org: { id: r.organisation_id, name: r.org_name, slug: r.org_slug }, matchedName: r.matched_name, records: recMap.get(`${r.person_id}|${r.organisation_id}`) ?? [], speeches: [] });
      pp.orgs.get(r.organisation_id)!.speeches.push({ id: r.contribution_ext_id, date: iso(r.sitting_date), debate: r.debate_title?.trim() ?? null, debateId: r.debate_ext_id, excerpt: r.excerpt });
    }
    return [...people.values()].map((p) => ({ person: p.person, orgs: [...p.orgs.values()] }));
  });
}

// ---------- Counts, last update and match basis, for the home page and each check's page ----------

const CHECK_FNS: Record<string, () => Promise<any>> = {
  "donors-suppliers": donorsAlsoSuppliers,
  "meetings-contracts": meetingsAndContracts,
  "gifts-meetings": giftsAndMeetings,
  "revolving-door": revolvingDoor,
  "late-registrations": lateRegistrations,
  "aggregated-donations": aggregatedDonations,
  "release-gaps": releaseGaps,
  "interests-speeches": interestsAndSpeeches,
};

/** The import steps (scripts/src/import-full.ts) whose data each check uses. */
const CHECK_STEPS: Record<string, string[]> = {
  "donors-suppliers": ["electoral-commission", "rmfi", "contracts"],
  "late-registrations": ["rmfi"],
  "revolving-door": ["business-appointments", "ministers-transparency", "contracts"],
  "meetings-contracts": ["ministers-transparency", "contracts"],
  "gifts-meetings": ["ministers-transparency"],
  "aggregated-donations": ["electoral-commission"],
  "release-gaps": ["ministers-transparency"],
  "interests-speeches": ["rmfi", "electoral-commission", "parliament-speeches"],
  "same-owner": ["companies-house"],
};

export type CheckCount = { count: number; unit: string; extra?: string };

/** One number per check, worked out from the check's own results. */
export async function crossCheckCount(id: string): Promise<CheckCount | null> {
  const f = CHECK_FNS[id];
  if (!f) return null;
  const d = await f();
  switch (id) {
    case "donors-suppliers":
      return { count: d.length, unit: d.length === 1 ? "organisation" : "organisations" };
    case "late-registrations": {
      const n = d.reduce((a: number, p: { entries: unknown[] }) => a + p.entries.length, 0);
      return { count: n, unit: n === 1 ? "entry" : "entries", extra: `from ${d.length} ${d.length === 1 ? "MP" : "MPs"}` };
    }
    case "revolving-door":
      return { count: d.items.length, unit: d.items.length === 1 ? "new role" : "new roles" };
    case "meetings-contracts":
    case "gifts-meetings": {
      const n = d.reduce((a: number, x: { orgs: unknown[] }) => a + x.orgs.length, 0);
      return { count: n, unit: n === 1 ? "organisation" : "organisations", extra: `in ${d.length} ${d.length === 1 ? "department" : "departments"}` };
    }
    default:
      return null;
  }
}

/** Every record id inside a check's results (fields named recordId or recordIds). */
function collectIds(x: unknown, out: Set<number>) {
  if (Array.isArray(x)) for (const v of x) collectIds(v, out);
  else if (x && typeof x === "object")
    for (const [k, v] of Object.entries(x)) {
      if (k === "recordId" && typeof v === "number") out.add(v);
      else if (k === "recordIds" && Array.isArray(v)) for (const n of v) typeof n === "number" && out.add(n);
      else if (v && typeof v === "object") collectIds(v, out);
    }
}
/** Every organisation id inside a check's results (objects under org, organisation or parentOrg). */
function collectOrgIds(x: unknown, out: Set<number>) {
  if (Array.isArray(x)) for (const v of x) collectOrgIds(v, out);
  else if (x && typeof x === "object")
    for (const [k, v] of Object.entries(x)) {
      if ((k === "org" || k === "organisation" || k === "parentOrg") && v && typeof v === "object" && typeof (v as any).id === "number") out.add((v as any).id);
      if (v && typeof v === "object") collectOrgIds(v, out);
    }
}

export type CheckUpdate = {
  /** The latest finished import of the registers this check uses. */
  last: { step: string; startedAt: string; finishedAt: string } | null;
  /** Records behind this check's matches first seen in that import (by stable source ID), from a source loaded before, dated in the 6 months before it. */
  newRecordIds: number[];
  /** How many records first added in that import are not counted as new: older, undated, or from a source's first load. */
  olderAddedCount: number;
  /** True when the check's rows carry record dates that can be compared (not for same-owner or release gaps). */
  tracksNew: boolean;
  /** How each organisation in the results is matched to its page: company (Companies House number), ec (Electoral Commission ID) or name. */
  orgBasis: Record<number, "company" | "ec" | "name">;
};

/** A record added in the last update counts as "new" only if it is dated within this many days before that update. */
export const RECENT_DAYS = 183;

export async function crossCheckUpdate(id: string, data: unknown): Promise<CheckUpdate> {
  const steps = CHECK_STEPS[id] ?? [];
  let last: CheckUpdate["last"] = null;
  if (steps.length) {
    try {
      const r = (
        await db.execute(sql`
          select step, started_at, finished_at from import_log
          where status = 'completed' and finished_at is not null and step in (${sql.join(steps.map((x) => sql`${x}`), sql`, `)})
          order by finished_at desc limit 1`)
      ).rows[0] as any;
      if (r) last = { step: r.step, startedAt: new Date(r.started_at).toISOString(), finishedAt: new Date(r.finished_at).toISOString() };
    } catch {
      // import log table not created yet
    }
  }
  const ids = new Set<number>();
  collectIds(data, ids);
  let newRecordIds: number[] = [];
  let olderAddedCount = 0;
  if (last && ids.size) {
    const list = [...ids];
    const found: number[] = [];
    // "New" means a recent record, not an old one brought in for the first time.
    const cutoff = new Date(new Date(last.startedAt).getTime() - RECENT_DAYS * 86400000).toISOString();
    for (let i = 0; i < list.length; i += 5000) {
      const part = list.slice(i, i + 5000);
      // First seen = when the record's stable source ID (source + its ID at the source) was first stored:
      // records are updated in place by that ID, so created_at is the first-seen date. A record is new only if
      //  - it was first seen in the last update,
      //  - its source had already been loaded before (a source's first load brings in history, not news), and
      //  - it has a date, within RECENT_DAYS before the update (no date: not counted as new).
      const r = await db.execute(
        sql`select r.id,
              (r.date is not null and r.date >= ${cutoff}
               and exists (select 1 from records r0 where r0.source_id = r.source_id and r0.created_at < ${last.startedAt})) as recent
            from records r
            where r.created_at >= ${last.startedAt} and r.id in (${sql.join(part.map((x) => sql`${x}`), sql`, `)})`,
      );
      for (const x of r.rows as any[]) {
        if (x.recent) found.push(Number(x.id));
        else olderAddedCount++;
      }
    }
    newRecordIds = found;
  }
  const orgIds = new Set<number>();
  collectOrgIds(data, orgIds);
  const orgBasis: CheckUpdate["orgBasis"] = {};
  if (orgIds.size) {
    const list = [...orgIds];
    for (let i = 0; i < list.length; i += 5000) {
      const part = list.slice(i, i + 5000);
      const r = await db.execute(sql`
        select o.id,
          bool_or(e.identity_type = 'companies_house_number') or bool_or(o.companies_house_id is not null) as company,
          bool_or(e.identity_type in ('ec_donor_id', 'ec_regulated_entity_id')) as ec
        from organisations o left join entity_identities e on e.entity_type = 'organisation' and e.entity_id = o.id
        where o.id in (${sql.join(part.map((x) => sql`${x}`), sql`, `)})
        group by o.id`);
      for (const x of r.rows as any[]) orgBasis[Number(x.id)] = x.company ? "company" : x.ec ? "ec" : "name";
    }
  }
  return { last, newRecordIds, olderAddedCount, tracksNew: id !== "same-owner" && id !== "release-gaps", orgBasis };
}
