import { format, parseISO, isValid } from "date-fns";

export function formatDate(dateStr?: string | null): string {
  if (!dateStr) return "Unknown date";
  const date = parseISO(dateStr);
  return isValid(date) ? format(date, "dd MMM yyyy") : dateStr;
}

export function formatDateTime(dateStr?: string | null): string {
  if (!dateStr) return "Unknown date/time";
  const date = parseISO(dateStr);
  return isValid(date) ? format(date, "dd MMM yyyy 'at' HH:mm") : dateStr;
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

export function formatPersonSubtitle(party?: string | null, chamber?: string | null, constituency?: string | null): string {
  const parts = [party, chamber, constituency].filter(Boolean);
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

export function formatRelationTypeLabel(type: string): string {
  return type.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatRecordTypeLabel(type: string): string {
  const map: Record<string, string> = {
    donation: "Donation",
    interest: "Registered Interest",
    travel: "Sponsored Travel",
    appg_officer: "APPG Officer",
    appg_support: "APPG Support",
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
    unreviewed: "Unreviewed",
    auto_ingested: "Auto-Ingested",
    human_checked: "Human Checked",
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
