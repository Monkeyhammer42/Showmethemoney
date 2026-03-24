import { extractAmountFromText } from "./format";

/** Record shape from profile APIs (camelCase; may include snake_case from proxies). */
type FinancialRecord = {
  recordType: string;
  amount?: string | null;
  interestDescription?: string | null;
  travelCost?: string | null;
  organisationId?: number | null;
  organisationName?: string | null;
  organisationSlug?: string | null;
  personId?: number | null;
  personName?: string | null;
  personSlug?: string | null;
};

function nonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

function coerceId(v: unknown): number | null {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** True when this record has a linked organisation (counterparty) for a person profile. */
function hasLinkedOrganisation(rec: FinancialRecord): boolean {
  const r = rec as Record<string, unknown>;
  if (coerceId(r.organisationId ?? r.organisation_id) != null) return true;
  if (nonEmptyString(r.organisationName ?? r.organisation_name)) return true;
  if (nonEmptyString(r.organisationSlug ?? r.organisation_slug)) return true;
  return false;
}

/** True when this record has a linked person for an organisation profile. */
function hasLinkedPerson(rec: FinancialRecord): boolean {
  const r = rec as Record<string, unknown>;
  if (coerceId(r.personId ?? r.person_id) != null) return true;
  if (nonEmptyString(r.personName ?? r.person_name)) return true;
  if (nonEmptyString(r.personSlug ?? r.person_slug)) return true;
  return false;
}

function isLinkedCounterparty(rec: FinancialRecord, entity: "person" | "organisation"): boolean {
  return entity === "person" ? hasLinkedOrganisation(rec) : hasLinkedPerson(rec);
}

function parseNumericAmount(rec: FinancialRecord): number | null {
  let amt =
    rec.amount ??
    (rec.recordType === "interest" && rec.interestDescription
      ? extractAmountFromText(rec.interestDescription)
      : null);
  if (!amt && rec.recordType === "travel") {
    const tc = rec.travelCost;
    if (tc) amt = tc;
  }
  if (!amt) return null;
  const n = parseFloat(String(amt).replace(/[^0-9.-]+/g, ""));
  return Number.isFinite(n) ? n : null;
}

/** Amount totals by record type, split by flow (person: received vs other; organisation: given vs other). */
export function splitFinancialTotals(records: FinancialRecord[], entity: "person" | "organisation") {
  const donation = { primary: 0, secondary: 0 };
  const interest = { primary: 0, secondary: 0 };
  const travel = { primary: 0, secondary: 0 };
  const total = { primary: 0, secondary: 0 };

  for (const r of records) {
    if (r.recordType !== "donation" && r.recordType !== "interest" && r.recordType !== "travel") {
      continue;
    }
    const n = parseNumericAmount(r);
    if (n === null) continue;
    const bucket = isLinkedCounterparty(r, entity) ? "primary" : "secondary";
    if (r.recordType === "donation") donation[bucket] += n;
    else if (r.recordType === "interest") interest[bucket] += n;
    else travel[bucket] += n;
    total[bucket] += n;
  }

  return { donation, interest, travel, total };
}

/** Record counts by type for header stats (received/given vs other). */
export function countRecordsByFlow(
  records: FinancialRecord[],
  recordType: "donation" | "interest" | "travel",
  entity: "person" | "organisation",
) {
  let primary = 0;
  let secondary = 0;
  for (const r of records) {
    if (r.recordType !== recordType) continue;
    if (isLinkedCounterparty(r, entity)) primary += 1;
    else secondary += 1;
  }
  return { primary, secondary };
}

export function formatSplitCount(primary: number, secondary: number): string {
  if (secondary === 0) return String(primary);
  return `${primary} · ${secondary}`;
}
