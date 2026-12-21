/**
 * Register dates are calendar days. They are stored as that day at midnight UTC, and read back
 * as the day itself, so no time zone can move them.
 *
 * Takes the day exactly as the source writes it:
 * - "2026-09-01", "2026-09-01T00:00:00", "2026-06-05T00:30:00+01:00" → 1 Sep 2026 / 5 Jun 2026
 *   (the day written, not the day after converting to another time zone);
 * - "01/09/2026" (day/month/year, as the Electoral Commission writes) → 1 Sep 2026;
 * - "1 September 2026" → 1 Sep 2026.
 * Returns undefined when there is no day to read.
 */
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export function calendarDate(v: string | Date | null | undefined): Date | undefined {
  if (v == null) return undefined;
  if (v instanceof Date) {
    if (isNaN(v.getTime())) return undefined;
    return new Date(Date.UTC(v.getUTCFullYear(), v.getUTCMonth(), v.getUTCDate()));
  }
  const s = String(v).trim();
  if (!s) return undefined;
  const make = (y: number, m: number, d: number) => {
    const out = new Date(Date.UTC(y, m - 1, d));
    return out.getUTCFullYear() === y && out.getUTCMonth() === m - 1 && out.getUTCDate() === d ? out : undefined;
  };
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return make(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  if (m) return make(Number(m[3]), Number(m[2]), Number(m[1]));
  m = /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,})\.?,?\s+(\d{4})$/.exec(s);
  if (m) {
    const mi = MONTHS.indexOf(m[2]!.slice(0, 3).toLowerCase());
    if (mi >= 0) return make(Number(m[3]), mi + 1, Number(m[1]));
  }
  return undefined;
}

/** The stored day as "YYYY-MM-DD". */
export function dayString(d: Date | null | undefined): string | null {
  if (!d || isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}
