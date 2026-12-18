import { db } from "../index";
import { chCompanyCache, chOfficers, chPscIndividuals, chPersonMatches } from "../schema/companies-house";
import { people } from "../schema/people";
import { eq, desc, sql, inArray, and, ne } from "drizzle-orm";

export type CompaniesHouseProfileSnapshot = {
  companyNumber: string;
  chUrl: string;
  cacheHit: boolean;
  fetchedAt: string | null;
  summary: {
    companyName: string | null;
    companyStatus: string | null;
    companyType: string | null;
    dateOfCreation: string | null;
    jurisdiction: string | null;
    sicCodes: string[];
    registeredOfficeAddress: string | null;
  };
  officers: Array<{
    name: string;
    officerRole: string;
    appointedOn: string | null;
    resignedOn: string | null;
    possibleMatches: PossiblePersonMatch[];
  }>;
  pscs: Array<{
    name: string;
    notifiedOn: string | null;
    ceasedOn: string | null;
    possibleMatches: PossiblePersonMatch[];
  }>;
};

/**
 * A person whose name matches a Companies House officer / PSC. Companies House does not
 * identify MPs, so this is always INFERRED unless an admin has confirmed it.
 */
export type PossiblePersonMatch = {
  personName: string;
  personSlug: string;
  matchMethod: string;
  /** "confirmed" = an admin checked it; "unconfirmed" = name match only. */
  status: "confirmed" | "unconfirmed";
};

async function matchesFor(column: "officer" | "psc", ids: number[]): Promise<Map<number, PossiblePersonMatch[]>> {
  const out = new Map<number, PossiblePersonMatch[]>();
  if (ids.length === 0) return out;
  const col = column === "officer" ? chPersonMatches.chOfficerId : chPersonMatches.chPscIndividualId;
  const rows = await db
    .select({ rowId: col, personName: people.name, personSlug: people.slug, matchMethod: chPersonMatches.matchMethod, reviewStatus: chPersonMatches.reviewStatus })
    .from(chPersonMatches)
    .innerJoin(people, eq(people.id, chPersonMatches.personId))
    .where(and(inArray(col, ids), ne(chPersonMatches.reviewStatus, "disputed")));
  for (const r of rows) {
    if (r.rowId == null) continue;
    if (!out.has(r.rowId)) out.set(r.rowId, []);
    out.get(r.rowId)!.push({
      personName: r.personName,
      personSlug: r.personSlug,
      matchMethod: r.matchMethod,
      status: r.reviewStatus === "human_checked" || r.reviewStatus === "corrected" ? "confirmed" : "unconfirmed",
    });
  }
  return out;
}

const OFFICER_LIMIT = 35;
const PSC_LIMIT = 25;

function normCompanyNumber(raw: string): string {
  return raw.trim().replace(/\s+/g, "");
}

function pickString(o: Record<string, unknown>, ...keys: string[]): string | null {
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
}

/** Flatten CH registered office address object to one line when present. */
function formatRegisteredOffice(addr: unknown): string | null {
  if (!addr || typeof addr !== "object") return null;
  const a = addr as Record<string, unknown>;
  const line = [a.premises, a.address_line_1, a.address_line_2, a.locality, a.region, a.postal_code, a.country]
    .filter((x) => typeof x === "string" && x.trim())
    .map((x) => (x as string).trim());
  return line.length > 0 ? line.join(", ") : null;
}

function extractSummary(profileJson: unknown): CompaniesHouseProfileSnapshot["summary"] {
  const empty: CompaniesHouseProfileSnapshot["summary"] = {
    companyName: null,
    companyStatus: null,
    companyType: null,
    dateOfCreation: null,
    jurisdiction: null,
    sicCodes: [],
    registeredOfficeAddress: null,
  };
  if (!profileJson || typeof profileJson !== "object") return empty;
  const o = profileJson as Record<string, unknown>;
  const sicRaw = o.sic_codes;
  const sicCodes: string[] = [];
  if (Array.isArray(sicRaw)) {
    for (const item of sicRaw) {
      if (typeof item === "string") sicCodes.push(item);
      else if (item && typeof item === "object" && "sic_text" in item && typeof (item as { sic_text?: string }).sic_text === "string") {
        sicCodes.push((item as { sic_text: string }).sic_text);
      }
    }
  }
  const addr = o.registered_office_address ?? o.registeredOfficeAddress;
  return {
    companyName: pickString(o, "company_name", "companyName"),
    companyStatus: pickString(o, "company_status", "companyStatus"),
    companyType: pickString(o, "type", "company_type", "companyType"),
    dateOfCreation: pickString(o, "date_of_creation", "dateOfCreation"),
    jurisdiction: pickString(o, "jurisdiction"),
    sicCodes,
    registeredOfficeAddress: formatRegisteredOffice(addr),
  };
}

/**
 * Companies House snapshot for an organisation profile: cache row + officers + PSCs.
 * Safe when cache is missing (still returns number + link; officers/psc may be empty).
 */
export async function getCompaniesHouseSnapshot(companyNumberRaw: string): Promise<CompaniesHouseProfileSnapshot | null> {
  const companyNumber = normCompanyNumber(companyNumberRaw);
  if (!companyNumber) return null;

  const chUrl = `https://find-and-update.company-information.service.gov.uk/company/${encodeURIComponent(companyNumber)}`;

  const [cacheRow] = await db
    .select({
      profileJson: chCompanyCache.profileJson,
      fetchedAt: chCompanyCache.fetchedAt,
    })
    .from(chCompanyCache)
    .where(eq(chCompanyCache.companyNumber, companyNumber))
    .limit(1);

  const officersRows = await db
    .select({
      id: chOfficers.id,
      name: chOfficers.name,
      officerRole: chOfficers.officerRole,
      appointedOn: chOfficers.appointedOn,
      resignedOn: chOfficers.resignedOn,
    })
    .from(chOfficers)
    .where(eq(chOfficers.companyNumber, companyNumber))
    .orderBy(desc(chOfficers.appointedOn), sql`${chOfficers.name}`)
    .limit(OFFICER_LIMIT);

  const pscRows = await db
    .select({
      id: chPscIndividuals.id,
      name: chPscIndividuals.name,
      notifiedOn: chPscIndividuals.notifiedOn,
      ceasedOn: chPscIndividuals.ceasedOn,
    })
    .from(chPscIndividuals)
    .where(eq(chPscIndividuals.companyNumber, companyNumber))
    .orderBy(desc(chPscIndividuals.notifiedOn), sql`${chPscIndividuals.name}`)
    .limit(PSC_LIMIT);

  const officerMatches = await matchesFor("officer", officersRows.map((r) => r.id));
  const pscMatches = await matchesFor("psc", pscRows.map((r) => r.id));

  const cacheHit = Boolean(cacheRow);
  const summary = extractSummary(cacheRow?.profileJson ?? null);

  const dayStr = (d: unknown): string | null => {
    if (d == null) return null;
    if (d instanceof Date) return d.toISOString().slice(0, 10);
    if (typeof d === "string") return d.slice(0, 10);
    return null;
  };

  return {
    companyNumber,
    chUrl,
    cacheHit,
    fetchedAt: cacheRow?.fetchedAt ? cacheRow.fetchedAt.toISOString() : null,
    summary,
    officers: officersRows.map((r) => ({
      name: r.name,
      officerRole: r.officerRole,
      appointedOn: dayStr(r.appointedOn),
      resignedOn: dayStr(r.resignedOn),
      possibleMatches: officerMatches.get(r.id) ?? [],
    })),
    pscs: pscRows.map((r) => ({
      name: r.name,
      notifiedOn: dayStr(r.notifiedOn),
      ceasedOn: dayStr(r.ceasedOn),
      possibleMatches: pscMatches.get(r.id) ?? [],
    })),
  };
}


export type PersonCompanyAppointment = {
  matchId: number;
  companyNumber: string;
  companyName: string | null;
  organisationSlug: string | null;
  officerName: string;
  role: string;
  appointedOn: string | null;
  resignedOn: string | null;
  status: "confirmed" | "unconfirmed";
  chUrl: string;
};

/** Companies House appointments whose officer / PSC name matches this person (never auto-verified). */
export async function getPersonCompanyAppointments(personId: number): Promise<PersonCompanyAppointment[]> {
  const res = await db.execute(sql`
    select m.id as match_id, m.review_status, o.company_number, o.name as officer_name, o.officer_role as role,
           o.appointed_on::text as start_date, o.resigned_on::text as end_date,
           c.profile_json->>'company_name' as company_name, org.slug as organisation_slug
      from ch_person_matches m
      join ch_officers o on o.id = m.ch_officer_id
      left join ch_company_cache c on c.company_number = o.company_number
      left join organisations org on org.companies_house_id = o.company_number
     where m.person_id = ${personId} and m.review_status <> 'disputed'
    union all
    select m.id, m.review_status, p.company_number, p.name, 'person with significant control',
           p.notified_on::text, p.ceased_on::text,
           c.profile_json->>'company_name', org.slug
      from ch_person_matches m
      join ch_psc_individuals p on p.id = m.ch_psc_individual_id
      left join ch_company_cache c on c.company_number = p.company_number
      left join organisations org on org.companies_house_id = p.company_number
     where m.person_id = ${personId} and m.review_status <> 'disputed'
     order by 6 desc nulls last`);
  type Row = { match_id: number; review_status: string; company_number: string; officer_name: string; role: string; start_date: string | null; end_date: string | null; company_name: string | null; organisation_slug: string | null };
  return (res.rows as Row[]).map((r) => ({
    matchId: r.match_id,
    companyNumber: r.company_number,
    companyName: r.company_name,
    organisationSlug: r.organisation_slug,
    officerName: r.officer_name,
    role: r.role,
    appointedOn: r.start_date,
    resignedOn: r.end_date,
    status: r.review_status === "human_checked" || r.review_status === "corrected" ? "confirmed" : "unconfirmed",
    chUrl: `https://find-and-update.company-information.service.gov.uk/company/${encodeURIComponent(r.company_number)}/officers`,
  }));
}

export type ChMatchReviewItem = PersonCompanyAppointment & { personName: string; personSlug: string };

/** Admin queue: unreviewed name-only Companies House matches. */
export async function listChMatchesForReview(limit = 50): Promise<ChMatchReviewItem[]> {
  const ids = await db
    .select({ id: chPersonMatches.id, personId: chPersonMatches.personId })
    .from(chPersonMatches)
    .where(eq(chPersonMatches.reviewStatus, "unreviewed"))
    .orderBy(chPersonMatches.id)
    .limit(Math.min(Math.max(limit, 1), 200));
  const out: ChMatchReviewItem[] = [];
  const byPerson = new Map<number, number[]>();
  for (const r of ids) {
    if (r.personId == null) continue;
    if (!byPerson.has(r.personId)) byPerson.set(r.personId, []);
    byPerson.get(r.personId)!.push(r.id);
  }
  for (const [personId, matchIds] of byPerson) {
    const [p] = await db.select({ name: people.name, slug: people.slug }).from(people).where(eq(people.id, personId));
    const appts = (await getPersonCompanyAppointments(personId)).filter((a) => matchIds.includes(a.matchId));
    for (const a of appts) out.push({ ...a, personName: p?.name ?? "", personSlug: p?.slug ?? "" });
  }
  return out;
}

/** Admin decision on a name-only match: confirm (human_checked) or reject (disputed, hidden). */
export async function reviewChMatch(matchId: number, decision: "confirm" | "reject"): Promise<boolean> {
  const res = await db
    .update(chPersonMatches)
    .set({ reviewStatus: decision === "confirm" ? "human_checked" : "disputed", updatedAt: new Date() })
    .where(eq(chPersonMatches.id, matchId))
    .returning({ id: chPersonMatches.id });
  return res.length > 0;
}
