import { format, parseISO, isValid } from "date-fns";

export function formatDate(dateStr?: string | null): string {
  if (!dateStr) return "Unknown date";
  // Register dates are stored as a day (midnight UTC). Read the day itself, so the date shown
  // never moves a day for someone whose device is set to another time zone.
  const dayOnly = /^(\d{4}-\d{2}-\d{2})(T00:00:00(\.000)?Z)?$/.exec(dateStr);
  const date = dayOnly ? parseISO(dayOnly[1]!) : parseISO(dateStr);
  return isValid(date) ? format(date, "d MMM yyyy") : dateStr;
}

export function formatDateTime(dateStr?: string | null): string {
  if (!dateStr) return "Unknown date/time";
  const date = parseISO(dateStr);
  return isValid(date) ? format(date, "d MMM yyyy 'at' HH:mm") : dateStr;
}

export function formatMoney(amount?: string | null): string {
  if (!amount) return "Amount not specified";
  const numericAmount = parseFloat(amount.replace(/[^0-9.-]+/g, ""));
  if (isNaN(numericAmount)) return amount;
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
    maximumFractionDigits: 0,
  }).format(numericAmount);
}

/**
 * Extract monetary value from interest/travel description text.
 * Handles: trailing total (e.g. "| 981.00"), multiple £ amounts (summed), or first £ amount.
 * Returns null if none found.
 */
export function extractAmountFromText(text?: string | null): string | null {
  if (!text || typeof text !== "string") return null;
  const clean = text.trim();

  // 1. Trailing total: "| 981.00" or "| 981" at end (common in register of interests)
  const trailingMatch = clean.match(/\|\s*([\d,]+(?:\.\d{2})?)\s*$/);
  if (trailingMatch) return trailingMatch[1].replace(/,/g, "");

  // 2. All £ amounts: sum them (e.g. "Flights (£435), accommodation (£346)" → 781)
  const poundMatches = [...clean.matchAll(/£\s*([\d,]+(?:\.\d{2})?)/g)];
  if (poundMatches.length > 0) {
    const sum = poundMatches.reduce((acc, m) => acc + parseFloat(m[1].replace(/,/g, "")), 0);
    return sum.toFixed(2);
  }

  // 3. First £ amount
  const firstMatch = clean.match(/£\s*([\d,]+(?:\.\d{2})?)/);
  if (firstMatch) return firstMatch[1].replace(/,/g, "");

  return null;
}

export function formatPersonSubtitle(party?: string | null, chamber?: string | null, constituency?: string | null): string {
  const parts = [party, chamber, constituency].filter(Boolean);
  return parts.length > 0 ? parts.join(" • ") : "No political details available";
}

/** Build subtitle including local roles when present (e.g. "MP for X • Councillor, Y Council"). */
export function formatPersonSubtitleWithLocal(
  party?: string | null,
  chamber?: string | null,
  constituency?: string | null,
  localCouncils?: Array<{ councilName: string; role?: string | null }> | null,
): string {
  const national = [party, chamber, constituency].filter(Boolean);
  const localParts: string[] = [];
  if (localCouncils?.length) {
    for (const c of localCouncils) {
      const role = c.role ? `${c.role.charAt(0).toUpperCase() + c.role.slice(1)}, ` : "";
      localParts.push(`${role}${c.councilName}`);
    }
  }
  const parts = [...national, ...localParts];
  return parts.length > 0 ? parts.join(" • ") : "No political details available";
}

export function formatOrganisationSubtitle(companyNumber?: string | null): string {
  return companyNumber ? `Company No: ${companyNumber}` : "Organisation";
}

export function formatAppgSubtitle(topic?: string | null): string {
  return topic ? `APPG on ${topic}` : "All-Party Parliamentary Group";
}

export function formatEntityTypeLabel(type: string): string {
  const map: Record<string, string> = {
    person: "Person",
    organisation: "Organisation",
    appg: "APPG",
    council: "Council",
  };
  return map[type.toLowerCase()] || type;
}

const RELATION_LABELS: Record<string, string> = {
  donated_to: "Donation to",
  received_donation_from: "Received donation from",
  has_interest_in: "Declared interest in",
  officer_of: "Officer of",
  director_of: "Director of",
  psc_of: "Person with significant control",
  supports_appg: "APPG role / support",
  sponsored_travel_for: "Sponsored travel",
  lobbied_by: "Lobbied by",
  associated_with: "Associated with",
};

export function formatRelationTypeLabel(type: string): string {
  const key = type.toLowerCase();
  return RELATION_LABELS[key] ?? type.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatRecordTypeLabel(type: string): string {
  const map: Record<string, string> = {
    donation: "Donation",
    interest: "Registered Interest",
    travel: "Sponsored Travel",
    appg_officer: "APPG Officer",
    appg_support: "APPG Support",
    contract: "Public Contract",
    business_appointment: "Business Appointment Advice",
    meeting: "Ministerial Meeting",
    public_funds: "Public funding (in the donations register, e.g. Short money and grants)",
  };
  return map[type.toLowerCase()] || type.replace(/_/g, " ");
}

export function formatDirectnessLabel(directness: string): string {
  return directness.charAt(0).toUpperCase() + directness.slice(1).toLowerCase();
}

export function formatConfidenceBandLabel(band: string): string {
  return `${band.charAt(0).toUpperCase() + band.slice(1).toLowerCase()} Confidence`;
}

export function formatReviewStatusLabel(status: string): string {
  const map: Record<string, string> = {
    unreviewed: "Not yet published",
    auto_ingested: "From official register — not individually reviewed",
    human_checked: "Reviewed by a person",
    disputed: "Disputed",
    corrected: "Corrected",
  };
  return map[status.toLowerCase()] || status.replace(/_/g, " ");
}

export function formatSourceTypeLabel(type: string): string {
  const map: Record<string, string> = {
    electoral_commission: "Electoral Commission",
    register_of_interests: "Register of Members' Financial Interests",
    appg_register: "Register of APPGs",
  };
  return map[type.toLowerCase()] || type.replace(/_/g, " ");
}

/** One date style everywhere: "3 Sep 2026". */
export function shortDate(d?: string | Date | null): string {
  if (!d) return "";
  // Source dates are calendar days stored as midnight UTC: show that day, whatever the device's time zone.
  if (d instanceof Date) return isValid(d) ? formatDate(d.toISOString()) : "";
  return formatDate(d);
}
