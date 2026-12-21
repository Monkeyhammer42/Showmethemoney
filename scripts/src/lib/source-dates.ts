/**
 * Works out, from a source's own raw row, the calendar day a record should carry.
 * Used by check-dates.ts to find records whose stored day differs from what the source says.
 * Every source date is a calendar day (YYYY-MM-DD): no time and no time-zone shift.
 */
import { calendarDate, dayString } from "@workspace/db/calendarDate";
import { parseLooseDate } from "./new-sources-parse.js";

export type SourceKind = "ec" | "rmfi" | "ni" | "lords" | "contracts" | "ministers" | "scottish" | "acoba" | "other";

export function sourceKind(sourceName: string): SourceKind {
  const n = sourceName.toLowerCase();
  if (n.startsWith("electoral commission")) return "ec";
  if (n.startsWith("register of members' financial interests")) return "rmfi";
  if (n.startsWith("northern ireland assembly")) return "ni";
  if (n.startsWith("house of lords register")) return "lords";
  if (n.startsWith("contracts finder")) return "contracts";
  if (n.startsWith("ministers' gifts")) return "ministers";
  if (n.startsWith("scottish parliament register")) return "scottish";
  if (n.startsWith("business appointment")) return "acoba";
  return "other";
}

/** London calendar day of an exact moment (GOV.UK publishing times are London times). */
export function londonDay(isoUtc: string): string | null {
  const d = new Date(isoUtc.endsWith("Z") || /[+-]\d\d:\d\d$/.test(isoUtc) ? isoUtc : `${isoUtc}Z`);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

const day = (v: unknown): string | null => (typeof v === "string" || v instanceof Date ? dayString(calendarDate(v) ?? null) : null);

/**
 * The day the record's main date should be, from its raw row.
 * Returns undefined when the raw row does not hold a date we can re-derive (nothing is changed then).
 * `stored` is the stored timestamp as written in the database (no zone), used only for ACOBA,
 * whose raw row keeps no date: there the stored moment is the source's own publishing time.
 */
export function expectedRecordDay(kind: SourceKind, raw: Record<string, unknown>, stored: string | null): string | null | undefined {
  switch (kind) {
    case "ec":
      return day(raw.AcceptedDate) ?? day(raw.ReceivedDate);
    case "rmfi":
      return day(raw.registrationDate);
    case "ni":
      return day(raw.RegisterEntryStartDate);
    case "lords":
      return day(raw.createdWhen);
    case "contracts":
      return day(raw.awardDate) ?? day(raw.published);
    case "scottish":
      return day(raw.date);
    case "ministers": {
      const key = Object.keys(raw).find((k) => /^date/i.test(k.trim()));
      if (!key) return undefined;
      const d = parseLooseDate(String(raw[key] ?? ""));
      return d ? dayString(d) : null;
    }
    case "acoba":
      // Only fix the old pattern (an exact time kept, not yet a calendar day); a midnight value is already a day.
      if (!stored || /T00:00:00/.test(stored)) return undefined;
      return londonDay(stored);
    default:
      return undefined;
  }
}

/** Electoral Commission donation details: received and accepted days from the raw row. */
export function expectedDonationDays(raw: Record<string, unknown>): { received: string | null; accepted: string | null } {
  return { received: day(raw.ReceivedDate), accepted: day(raw.AcceptedDate) };
}
