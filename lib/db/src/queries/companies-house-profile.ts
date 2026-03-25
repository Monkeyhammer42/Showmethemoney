import { db } from "../index";
import { chCompanyCache, chOfficers, chPscIndividuals } from "../schema/companies-house";
import { eq, desc, sql } from "drizzle-orm";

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
  }>;
  pscs: Array<{
    name: string;
    notifiedOn: string | null;
    ceasedOn: string | null;
  }>;
};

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
      name: chPscIndividuals.name,
      notifiedOn: chPscIndividuals.notifiedOn,
      ceasedOn: chPscIndividuals.ceasedOn,
    })
    .from(chPscIndividuals)
    .where(eq(chPscIndividuals.companyNumber, companyNumber))
    .orderBy(desc(chPscIndividuals.notifiedOn), sql`${chPscIndividuals.name}`)
    .limit(PSC_LIMIT);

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
    })),
    pscs: pscRows.map((r) => ({
      name: r.name,
      notifiedOn: dayStr(r.notifiedOn),
      ceasedOn: dayStr(r.ceasedOn),
    })),
  };
}
