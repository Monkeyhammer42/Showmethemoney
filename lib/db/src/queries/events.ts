import { db } from "../index";
import { sql } from "drizzle-orm";
import { PERSON_ROLE_KIND_LABELS } from "../schema/person-roles";

/**
 * Dated "things that occurred" for a person or organisation, built from data we already hold:
 * - Parliament roles (started / ended a post, committee, party affiliation, House membership)
 * - Companies House (company incorporated / dissolved; officer appointed / resigned)
 *
 * Wording is deliberately neutral ("occurred on", "began", "ended"). Each event carries a link
 * to the original public page and says whether the link to this profile is verified (matched
 * by an official identifier) or inferred (e.g. a Companies House officer matched by name only).
 */
export type EntityEvent = {
  /** Stable key for React lists. */
  key: string;
  date: string; // YYYY-MM-DD
  eventType:
    | "role_started"
    | "role_ended"
    | "house_joined"
    | "house_left"
    | "company_incorporated"
    | "company_dissolved"
    | "officer_appointed"
    | "officer_resigned";
  label: string;
  detail: string | null;
  sourceName: string;
  sourceUrl: string | null;
  directness: "direct" | "inferred";
  /** Shown as a note when the link is inferred. */
  directnessNote: string | null;
};

const CH_BASE = "https://find-and-update.company-information.service.gov.uk/company/";

function inRange(d: string, from?: string, to?: string): boolean {
  if (from && d < from) return false;
  if (to && d > to) return false;
  return true;
}

function day(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

function houseName(h: string | null, title: string): string {
  const v = (h || title || "").toLowerCase();
  if (v.includes("lords")) return "the House of Lords";
  if (v.includes("commons")) return "the House of Commons";
  return h || title;
}

export async function getPersonEvents(
  slug: string,
  opts: { from?: string; to?: string } = {},
): Promise<EntityEvent[] | null> {
  const person = await db.execute(sql`select id from people where slug = ${slug} limit 1`);
  const personId = (person.rows[0] as { id: number } | undefined)?.id;
  if (personId == null) return null;

  const events: EntityEvent[] = [];

  const roles = await db.execute(sql`
    select r.id, r.role_kind, r.title, r.detail, r.house, r.start_date::text as start_date,
           r.end_date::text as end_date, r.source_url, r.directness, s.name as source_name
      from person_roles r
      left join sources s on s.id = r.source_id
     where r.person_id = ${personId}
       and r.review_status not in ('unreviewed', 'disputed')`);
  type RoleRow = {
    id: number; role_kind: string; title: string; detail: string | null; house: string | null;
    start_date: string | null; end_date: string | null; source_url: string | null;
    directness: "direct" | "inferred"; source_name: string | null;
  };
  for (const r of roles.rows as RoleRow[]) {
    const sourceName = r.source_name ?? "UK Parliament Members API";
    const kind = PERSON_ROLE_KIND_LABELS[r.role_kind] ?? "Role";
    const what = r.detail ? `${r.title} (${r.detail})` : r.title;
    const isHouse = r.role_kind === "house_membership";
    const start = day(r.start_date);
    const end = day(r.end_date);
    const common = {
      sourceName,
      sourceUrl: r.source_url,
      directness: r.directness,
      directnessNote: r.directness === "inferred" ? "Inferred link" : null,
    };
    if (start) {
      events.push({
        key: `role-${r.id}-start`,
        date: start,
        eventType: isHouse ? "house_joined" : "role_started",
        label: isHouse ? `Became a Member of ${houseName(r.house, r.title)}` : `${kind} began: ${what}`,
        detail: isHouse ? r.detail : null,
        ...common,
      });
    }
    if (end) {
      events.push({
        key: `role-${r.id}-end`,
        date: end,
        eventType: isHouse ? "house_left" : "role_ended",
        label: isHouse ? `Membership of ${houseName(r.house, r.title)} ended` : `${kind} ended: ${what}`,
        detail: isHouse ? r.detail : null,
        ...common,
      });
    }
  }

  // Companies House appointments linked to this person. These links come from name matching
  // unless a person has confirmed them, so they are labelled as inferred.
  const appts = await db.execute(sql`
    select m.id, m.review_status, o.company_number, o.officer_role,
           o.appointed_on::text as appointed_on, o.resigned_on::text as resigned_on,
           c.profile_json->>'company_name' as company_name
      from ch_person_matches m
      join ch_officers o on o.id = m.ch_officer_id
      left join ch_company_cache c on c.company_number = o.company_number
     where m.person_id = ${personId} and m.review_status <> 'disputed'`);
  type ApptRow = {
    id: number; review_status: string; company_number: string; officer_role: string;
    appointed_on: string | null; resigned_on: string | null; company_name: string | null;
  };
  for (const a of appts.rows as ApptRow[]) {
    const confirmed = a.review_status === "human_checked" || a.review_status === "corrected";
    const company = a.company_name ?? `company ${a.company_number}`;
    const common = {
      detail: null,
      sourceName: "Companies House",
      sourceUrl: `${CH_BASE}${encodeURIComponent(a.company_number)}/officers`,
      directness: (confirmed ? "direct" : "inferred") as "direct" | "inferred",
      directnessNote: confirmed ? null : "Inferred — matched by name only",
    };
    const role = a.officer_role.replace(/-/g, " ");
    const ap = day(a.appointed_on);
    const rs = day(a.resigned_on);
    if (ap) events.push({ key: `ch-${a.id}-ap`, date: ap, eventType: "officer_appointed", label: `Appointed ${role} of ${company}`, ...common });
    if (rs) events.push({ key: `ch-${a.id}-rs`, date: rs, eventType: "officer_resigned", label: `Resigned as ${role} of ${company}`, ...common });
  }

  return sortAndFilter(events, opts);
}

export async function getOrganisationEvents(
  slug: string,
  opts: { from?: string; to?: string } = {},
): Promise<EntityEvent[] | null> {
  const org = await db.execute(sql`select id, companies_house_id from organisations where slug = ${slug} limit 1`);
  const row = org.rows[0] as { id: number; companies_house_id: string | null } | undefined;
  if (!row) return null;
  const events: EntityEvent[] = [];
  const companyNumber = row.companies_house_id?.trim();
  if (!companyNumber) return events;

  const url = `${CH_BASE}${encodeURIComponent(companyNumber)}`;
  const cache = await db.execute(sql`
    select profile_json->>'date_of_creation' as created, profile_json->>'date_of_cessation' as ceased
      from ch_company_cache where company_number = ${companyNumber} limit 1`);
  const c = cache.rows[0] as { created: string | null; ceased: string | null } | undefined;
  const base = { detail: null, sourceName: "Companies House", directness: "direct" as const, directnessNote: null };
  const created = day(c?.created);
  const ceased = day(c?.ceased);
  if (created) events.push({ key: "co-created", date: created, eventType: "company_incorporated", label: "Company incorporated", sourceUrl: url, ...base });
  if (ceased) events.push({ key: "co-ceased", date: ceased, eventType: "company_dissolved", label: "Company dissolved", sourceUrl: url, ...base });

  const officers = await db.execute(sql`
    select id, name, officer_role, appointed_on::text as appointed_on, resigned_on::text as resigned_on
      from ch_officers where company_number = ${companyNumber}`);
  type OffRow = { id: number; name: string; officer_role: string; appointed_on: string | null; resigned_on: string | null };
  for (const o of officers.rows as OffRow[]) {
    const role = o.officer_role.replace(/-/g, " ");
    const ap = day(o.appointed_on);
    const rs = day(o.resigned_on);
    const common = { ...base, sourceUrl: `${url}/officers` };
    if (ap) events.push({ key: `off-${o.id}-ap`, date: ap, eventType: "officer_appointed", label: `${o.name} appointed ${role}`, ...common });
    if (rs) events.push({ key: `off-${o.id}-rs`, date: rs, eventType: "officer_resigned", label: `${o.name} resigned as ${role}`, ...common });
  }
  return sortAndFilter(events, opts);
}

function sortAndFilter(events: EntityEvent[], opts: { from?: string; to?: string }): EntityEvent[] {
  return events
    .filter((e) => inRange(e.date, opts.from, opts.to))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.label.localeCompare(b.label)));
}
