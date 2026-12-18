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
      ? new Date(interest.registrationDate)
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
  if (donors.length > 0) {
    const first = donors[0];
    if (first.Name) sponsor = String(first.Name).substring(0, 200);
    if (first.Value) cost = String(first.Value);
  }

  const registeredDate =
    interest.registrationDate && typeof interest.registrationDate === "string"
      ? new Date(interest.registrationDate)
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
