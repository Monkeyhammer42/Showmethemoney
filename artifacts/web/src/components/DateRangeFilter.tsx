import * as React from "react";

export type TimeWindowPreset = "all" | "12m" | "3y";

export type DateRange = {
  /** Inclusive, YYYY-MM-DD, or "" for open-ended. */
  from: string;
  to: string;
  /** Preset that produced the range, or "custom" when typed in. */
  preset: TimeWindowPreset | "custom";
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;

function isoDaysAgo(years: number): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() - years);
  return d.toISOString().slice(0, 10);
}

export function rangeForPreset(p: TimeWindowPreset): DateRange {
  if (p === "12m") return { from: isoDaysAgo(1), to: "", preset: p };
  if (p === "3y") return { from: isoDaysAgo(3), to: "", preset: p };
  return { from: "", to: "", preset: "all" };
}

/** Preset to hand to panels that only understand presets (custom → "all"). */
export function presetForPanels(r: DateRange): TimeWindowPreset {
  return r.preset === "custom" ? "all" : r.preset;
}

export function isRangeActive(r: DateRange): boolean {
  return Boolean(r.from || r.to);
}

/** True if an ISO-ish date string falls inside the range (inclusive). Undated items → `undated` arg. */
export function inDateRange(date: string | null | undefined, r: DateRange, undated = true): boolean {
  if (!isRangeActive(r)) return true;
  if (!date) return undated;
  const d = String(date).slice(0, 10);
  if (!ISO.test(d)) return undated;
  if (r.from && d < r.from) return false;
  if (r.to && d > r.to) return false;
  return true;
}

/** True if a period [start, end] overlaps the range. Open ends are treated as unbounded. */
export function overlapsDateRange(start: string | null, end: string | null, r: DateRange): boolean {
  if (!isRangeActive(r)) return true;
  const s = start ? start.slice(0, 10) : "";
  const e = end ? end.slice(0, 10) : "";
  if (r.from && e && e < r.from) return false;
  if (r.to && s && s > r.to) return false;
  return true;
}

/** Read ?from=&to= from the URL so filtered views can be shared as links. */
export function useUrlDateRange(): [DateRange, (r: DateRange) => void] {
  const initial = React.useMemo<DateRange>(() => {
    if (typeof window === "undefined") return rangeForPreset("all");
    const p = new URLSearchParams(window.location.search);
    const from = p.get("from") ?? "";
    const to = p.get("to") ?? "";
    if (ISO.test(from) || ISO.test(to)) {
      return { from: ISO.test(from) ? from : "", to: ISO.test(to) ? to : "", preset: "custom" };
    }
    return rangeForPreset("all");
  }, []);
  const [range, setRange] = React.useState<DateRange>(initial);
  const update = React.useCallback((r: DateRange) => {
    setRange(r);
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (r.from) url.searchParams.set("from", r.from);
    else url.searchParams.delete("from");
    if (r.to) url.searchParams.set("to", r.to);
    else url.searchParams.delete("to");
    window.history.replaceState(window.history.state, "", url.toString());
  }, []);
  return [range, update];
}

const chip = (active: boolean) =>
  "px-3 py-1.5 rounded-full border-2 text-xs font-semibold transition-all " +
  (active
    ? "bg-primary text-primary-foreground border-primary shadow-sm"
    : "bg-card text-foreground border-border hover:border-primary/40");

/**
 * Time filter: quick presets plus custom From / To dates.
 * Applies to the record timeline and roles; analysis panels use the nearest preset.
 */
export function DateRangeFilter({
  value,
  onChange,
  idPrefix = "date-range",
}: {
  value: DateRange;
  onChange: (r: DateRange) => void;
  idPrefix?: string;
}) {
  const invalid = Boolean(value.from && value.to && value.from > value.to);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground w-full sm:w-auto sm:mr-1">
          Time window
        </span>
        {(["all", "12m", "3y"] as const).map((w) => (
          <button key={w} type="button" onClick={() => onChange(rangeForPreset(w))} className={chip(value.preset === w)}>
            {w === "all" ? "All time" : w === "12m" ? "Last 12 months" : "Last 3 years"}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label htmlFor={`${idPrefix}-from`} className="flex flex-col text-xs font-semibold text-muted-foreground">
          From
          <input
            id={`${idPrefix}-from`}
            type="date"
            value={value.from}
            max={value.to || undefined}
            onChange={(e) => onChange({ from: e.target.value, to: value.to, preset: "custom" })}
            className="mt-1 rounded-md border border-border bg-background px-2 py-1 text-sm text-foreground"
          />
        </label>
        <label htmlFor={`${idPrefix}-to`} className="flex flex-col text-xs font-semibold text-muted-foreground">
          To
          <input
            id={`${idPrefix}-to`}
            type="date"
            value={value.to}
            min={value.from || undefined}
            onChange={(e) => onChange({ from: value.from, to: e.target.value, preset: "custom" })}
            className="mt-1 rounded-md border border-border bg-background px-2 py-1 text-sm text-foreground"
          />
        </label>
        {isRangeActive(value) && (
          <button type="button" onClick={() => onChange(rangeForPreset("all"))} className="text-xs font-semibold text-primary hover:underline pb-1.5">
            Clear dates
          </button>
        )}
      </div>
      {invalid && (
        <p className="text-xs text-red-700" role="alert">
          “From” is after “To” — nothing can match. Swap the dates.
        </p>
      )}
      {value.preset === "custom" && isRangeActive(value) && (
        <p className="text-xs text-muted-foreground">
          Custom dates apply to the record list and roles. Analysis charts show all time for custom ranges.
        </p>
      )}
    </div>
  );
}
