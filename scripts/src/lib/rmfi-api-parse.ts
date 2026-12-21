import { calendarDate } from "@workspace/db/calendarDate";
/**
 * Shared parsing for Parliament Register of Members' Financial Interests API payloads.
 * Used by the RMFI importer and import-assessment (uncategorised row export).
 */

/** Categories that should be imported as travel records (not interests). */
export const TRAVEL_CATEGORIES = new Set(["Visits outside the UK"]);

export type InterestEntry = {
  mpName: string;
  category: string;
  description: string;
  registeredDate?: Date | null;
};

export type TravelEntry = {
  mpName: string;
  category: string;
  description: string;
  registeredDate?: Date | null;
  destination: string;
  purpose: string;
  cost: string | null;
  sponsor: string;
  /** The register marks this sponsor as a private individual: no organisation is created. */
  sponsorIsPrivate: boolean;
  /** Companies House number written in the sponsor's name, e.g. "(Company No. 08114952)". */
  sponsorCompanyNumber: string | null;
  travelDates: string;
};

export type ApiField = {
  name?: string | null;
  value?: unknown;
  values?: ApiField[][] | null;
};

export type ApiInterest = {
  id?: number;
  summary?: string | null;
  category?: { name?: string | null } | null;
  member?: {
    id?: number | null;
    nameDisplayAs?: string | null;
    nameListAs?: string | null;
    house?: string | null;
    party?: string | null;
    memberFrom?: string | null;
  } | null;
  registrationDate?: string | null;
  fields?: ApiField[] | null;
};

export function getFieldValue(fields: ApiField[] | null | undefined, name: string): string | null {
  if (!fields) return null;
  const f = fields.find((x) => x.name === name);
  if (!f || f.value == null) return null;
  return String(f.value).trim() || null;
}

export function getFieldValues(fields: ApiField[] | null | undefined, name: string): Record<string, unknown>[] {
  if (!fields) return [];
  const f = fields.find((x) => x.name === name);
  if (!f?.values || !Array.isArray(f.values)) return [];
  const out: Record<string, unknown>[] = [];
  for (const group of f.values) {
    if (!Array.isArray(group)) continue;
    const obj: Record<string, unknown> = {};
    for (const item of group) {
      if (item?.name && item.value != null) obj[item.name] = item.value;
    }
    if (Object.keys(obj).length > 0) out.push(obj);
  }
  return out;
}

export function flattenFieldText(fields: ApiField[] | null | undefined): string[] {
  if (!fields || fields.length === 0) return [];
  const out: string[] = [];

  const walk = (field: ApiField): void => {
    if (typeof field.value === "string" && field.value.trim()) {
      out.push(field.value.trim());
    }
    if (field.values) {
      for (const group of field.values) {
        for (const child of group) walk(child);
      }
    }
  };

  for (const field of fields) walk(field);
  return out;
}

export function toInterestEntry(interest: ApiInterest): InterestEntry | null {
  const mpName =
    interest.member?.nameDisplayAs?.trim() ||
    interest.member?.nameListAs?.trim() ||
    "";
  const category = interest.category?.name?.trim() || "General";
  const summary = interest.summary?.trim() || "";
  const fieldText = flattenFieldText(interest.fields).join(" | ");
  const description = [summary, fieldText].filter(Boolean).join(" | ").trim();

  if (!mpName || !description) return null;

  const registeredDate =
    interest.registrationDate && typeof interest.registrationDate === "string"
      ? (calendarDate(interest.registrationDate) ?? new Date(NaN))
      : null;

  return {
    mpName: mpName.substring(0, 100),
    category: category.substring(0, 100),
    description: description.substring(0, 1000),
    registeredDate: registeredDate && !Number.isNaN(registeredDate.getTime()) ? registeredDate : null,
  };
}

export function parseTravelFromApiInterest(interest: ApiInterest): TravelEntry | null {
  const category = interest.category?.name?.trim() || "";
  if (!TRAVEL_CATEGORIES.has(category)) return null;

  const mpName =
    interest.member?.nameDisplayAs?.trim() ||
    interest.member?.nameListAs?.trim() ||
    "";
  const summary = interest.summary?.trim() || "";
  const fieldText = flattenFieldText(interest.fields).join(" | ");
  const description = [summary, fieldText].filter(Boolean).join(" | ").trim();

  if (!mpName || !description) return null;

  const fields = interest.fields ?? [];
  const purpose = getFieldValue(fields, "Purpose") ?? summary;
  const startDate = getFieldValue(fields, "StartDate");
  const endDate = getFieldValue(fields, "EndDate");
  const travelDates = [startDate, endDate].filter(Boolean).join(" – ") || "Date not specified";

  const visitLocs = getFieldValues(fields, "VisitLocations");
  const destinationParts: string[] = [];
  for (const loc of visitLocs) {
    const country = loc.Country ? String(loc.Country) : "";
    const dest = loc.Destination ? String(loc.Destination) : "";
    if (country) destinationParts.push(dest ? `${dest}, ${country}` : country);
  }
  const destination = destinationParts.length > 0 ? destinationParts.join("; ") : "Overseas";

  const donors = getFieldValues(fields, "Donors");
  let sponsor = "Unknown";
  let cost: string | null = null;
  let sponsorIsPrivate = false;
  let sponsorCompanyNumber: string | null = null;
  if (donors.length > 0) {
    const first = donors[0];
    if (first.Name) {
      const split = splitCompanyNumber(String(first.Name));
      sponsor = split.name.substring(0, 200);
      sponsorCompanyNumber = split.companyNumber;
    }
    if (first.Value) cost = String(first.Value);
    sponsorIsPrivate = first.IsPrivateIndividual === true;
  }

  const registeredDate =
    interest.registrationDate && typeof interest.registrationDate === "string"
      ? (calendarDate(interest.registrationDate) ?? new Date(NaN))
      : null;

  return {
    mpName: mpName.substring(0, 100),
    category: category.substring(0, 100),
    description: description.substring(0, 1000),
    registeredDate: registeredDate && !Number.isNaN(registeredDate.getTime()) ? registeredDate : null,
    destination: destination.substring(0, 255),
    purpose: purpose.substring(0, 500),
    cost,
    sponsor: sponsor.substring(0, 255),
    sponsorIsPrivate,
    sponsorCompanyNumber,
    travelDates: travelDates.substring(0, 100),
  };
}

/** How the importer would treat this row (skipped rows have a human-readable reason). */
export function classifyRmfiInterest(interest: ApiInterest):
  | { outcome: "travel" }
  | { outcome: "interest" }
  | { outcome: "skipped"; reason: string } {
  if (parseTravelFromApiInterest(interest)) return { outcome: "travel" };
  if (toInterestEntry(interest)) return { outcome: "interest" };
  const category = interest.category?.name?.trim() || "";
  const mpName =
    interest.member?.nameDisplayAs?.trim() ||
    interest.member?.nameListAs?.trim() ||
    "";
  const summary = interest.summary?.trim() || "";
  const fieldText = flattenFieldText(interest.fields).join(" | ");
  const description = [summary, fieldText].filter(Boolean).join(" | ").trim();
  if (TRAVEL_CATEGORIES.has(category)) {
    if (!mpName || !description) {
      return { outcome: "skipped", reason: "travel_category_missing_name_or_description" };
    }
    return { outcome: "skipped", reason: "travel_category_parse_failed" };
  }
  if (!mpName) return { outcome: "skipped", reason: "missing_member_name" };
  if (!description) return { outcome: "skipped", reason: "missing_description" };
  return { outcome: "skipped", reason: "unknown_skip" };
}

/** Who or what an interest names, taken only from the register's own structured fields. */
export type InterestCounterparty = {
  /** Organisation named in the declaration (donor, payer or company). Null for private individuals. */
  orgName: string | null;
  /** Companies House number, only when the register itself gives one from Companies House. */
  companyNumber: string | null;
  /** How the organisation is linked, in neutral words. */
  linkLabel: string | null;
  /** Declared value in GBP, if any. */
  amount: string | null;
  /** APPG named in the declaration's own "Appg" field. */
  appgName: string | null;
};

const DONOR_CATEGORIES = new Set([
  "Donations and other support (including loans) for activities as an MP",
  "Gifts, benefits and hospitality from UK sources",
  "Gifts and benefits from sources outside the UK",
]);

const PRIVATE_DONOR = /^(individual|private individual)$/i;

export function interestCounterparty(interest: ApiInterest): InterestCounterparty {
  const fields = interest.fields ?? [];
  const category = interest.category?.name?.trim() ?? "";
  const out: InterestCounterparty = {
    orgName: null,
    companyNumber: null,
    linkLabel: null,
    amount: null,
    appgName: cleanAppgName(getFieldValue(fields, "Appg")),
  };

  if (DONOR_CATEGORIES.has(category)) {
    const value = getFieldValue(fields, "Value");
    out.amount = value && /^\d+(\.\d+)?$/.test(value) ? value : null;
    const status = getFieldValue(fields, "DonorStatus") ?? "";
    if (!PRIVATE_DONOR.test(status)) {
      out.orgName = getFieldValue(fields, "DonorCompanyName") ?? getFieldValue(fields, "DonorName");
      if (/companies house/i.test(getFieldValue(fields, "DonorCompanyIdentifierSource") ?? "")) {
        out.companyNumber = getFieldValue(fields, "DonorCompanyIdentifier");
      }
      out.linkLabel = category.startsWith("Donations") ? "Declared donation or support" : "Declared gift or hospitality";
    }
  } else if (category === "Employment and earnings") {
    const isPrivate = fields.find((f) => f.name === "PayerIsPrivateIndividual")?.value === true;
    if (!isPrivate) {
      out.orgName = getFieldValue(fields, "PayerName");
      out.linkLabel = "Declared employment or earnings";
    }
  } else if (category === "Shareholdings") {
    out.orgName = getFieldValue(fields, "OrganisationName");
    out.linkLabel = "Declared shareholding";
  }

  if (out.orgName) {
    const split = splitCompanyNumber(out.orgName);
    out.orgName = split.name.replace(/\s+/g, " ").trim().substring(0, 200) || null;
    if (!out.companyNumber && split.companyNumber) out.companyNumber = split.companyNumber;
  }
  if (!out.orgName) {
    out.companyNumber = null;
    out.linkLabel = null;
  }
  return out;
}

/**
 * Members write APPG names in different ways ("APPG for Italy", "Italy APPG",
 * "All-Party Parliamentary Group for Italy"). Strip only that wording so the same group
 * gets one page; the rest of the name is kept exactly as written.
 */
export function cleanAppgName(raw: string | null): string | null {
  if (!raw) return null;
  let s = raw.replace(/\s+/g, " ").trim();
  s = s.replace(/^(the\s+)?(all[- ]party (parliamentary )?group|appg)\b\s*(for|on|of)?\s*/i, "");
  s = s.replace(/\s*\b(all[- ]party (parliamentary )?group|appg)\s*$/i, "");
  s = s.replace(/^the\s+/i, "");
  s = s.replace(/^[\s:–-]+|[\s:–-]+$/g, "").trim();
  if (s.length < 2 || /^(n\/?a|none|not applicable)$/i.test(s)) return null;
  return s.substring(0, 150);
}

/**
 * Members sometimes write the company number into the name, e.g.
 * "Conservative Friends of Israel Limited (Company No. 08114952)" or "PDGN Limited - Company No. 10339168".
 * Take the number out (it is an official identifier) and keep the rest of the name as written.
 */
export function splitCompanyNumber(raw: string): { name: string; companyNumber: string | null } {
  const re = /[\s,(–-]*\(?\s*(?:company|co\.?|registered company|company registration)\s*(?:no\.?|number|reg(?:istration)?\.?\s*no\.?)\s*:?\s*([A-Z]{2}\d{6}|\d{6,8})\s*\)?/i;
  const m = raw.match(re);
  if (!m || m.index == null) return { name: raw.trim(), companyNumber: null };
  const name = (raw.slice(0, m.index) + raw.slice(m.index + m[0].length)).replace(/\s+/g, " ").replace(/[\s,(–-]+$/, "").trim();
  const num = m[1].toUpperCase();
  let clean = name || raw.trim();
  // "Network (PDGN Limited - Company No. 1)" leaves an open bracket: close it.
  if ((clean.match(/\(/g) ?? []).length > (clean.match(/\)/g) ?? []).length) clean += ")";
  return { name: clean, companyNumber: /^\d+$/.test(num) ? num.padStart(8, "0") : num };
}
