import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Badge, EmptyState } from "@/components/shared";
import { Loader2, Heart } from "lucide-react";
import { Link } from "wouter";
import { getRecordRoute } from "@/lib/routes";
import { SupportiveSection } from "@/components/SupportiveSection";

type EntityType = "person" | "organisation";
type RecordTypeFilter = "all" | "donation" | "interest" | "travel" | "other";
type TimeWindowFilter = "all" | "12m" | "3y";

function getRecordTypes(recordTypeFilter: RecordTypeFilter): string[] | undefined {
  switch (recordTypeFilter) {
    case "donation":
      return ["donation"];
    case "interest":
      return ["interest"];
    case "travel":
      return ["travel"];
    case "other":
      return ["appg_officer", "appg_support"];
    default:
      return undefined;
  }
}

function withinTimeWindow(dateKey: string, timeWindowFilter: TimeWindowFilter) {
  if (timeWindowFilter === "all") return true;
  const now = new Date();
  const cutoff = new Date(now);
  cutoff.setFullYear(now.getFullYear() - (timeWindowFilter === "12m" ? 1 : 3));
  const d = new Date(`${dateKey}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return true;
  return d >= cutoff;
}

export function PatternsPanel(props: {
  entityType: EntityType;
  entityId: number;
  recordTypeFilter: RecordTypeFilter;
  timeWindowFilter: TimeWindowFilter;
}) {
  const recordTypes = getRecordTypes(props.recordTypeFilter);

  const { data: sameDay, isLoading: sameDayLoading } = useQuery({
    queryKey: ["patterns-same-day", props.entityType, props.entityId, props.recordTypeFilter, props.timeWindowFilter],
    enabled: props.entityId > 0,
    staleTime: 3 * 60 * 1000,
    queryFn: async () => {
      const url = new URL(
        `/api/analytics/same-day?entityType=${encodeURIComponent(props.entityType)}&entityId=${props.entityId}&limit=6`,
        window.location.origin,
      );
      if (recordTypes) url.searchParams.set("recordTypes", recordTypes.join(","));
      const res = await fetch(url.toString());
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return res.json() as Promise<{
        clusters: Array<{ dateKey: string; count: number; recordIds: number[]; evidence: { high: number; medium: number; low: number } }>;
      }>;
    },
  });

  const { data: burst, isLoading: burstLoading } = useQuery({
    queryKey: ["patterns-burst", props.entityType, props.entityId, props.recordTypeFilter, props.timeWindowFilter],
    enabled: props.entityId > 0,
    staleTime: 3 * 60 * 1000,
    queryFn: async () => {
      const url = new URL(
        `/api/analytics/burst-activity?entityType=${encodeURIComponent(props.entityType)}&entityId=${props.entityId}&windowDays=30&topLimit=3&bucketGranularity=month`,
        window.location.origin,
      );
      if (recordTypes) url.searchParams.set("recordTypes", recordTypes.join(","));
      const res = await fetch(url.toString());
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return res.json() as Promise<{
        peakWindows: Array<{
          windowStart: string;
          windowEnd: string;
          count: number;
          recordIds: number[];
          evidence: { high: number; medium: number; low: number };
        }>;
      }>;
    },
  });

  const sameDayClusters = React.useMemo(() => {
    const clusters = sameDay?.clusters ?? [];
    if (props.timeWindowFilter === "all") return clusters;
    return clusters.filter((c) => withinTimeWindow(c.dateKey, props.timeWindowFilter));
  }, [sameDay, props.timeWindowFilter]);

  const peakWindows = React.useMemo(() => {
    const windows = burst?.peakWindows ?? [];
    if (props.timeWindowFilter === "all") return windows;
    return windows.filter((w) => withinTimeWindow(w.windowEnd, props.timeWindowFilter));
  }, [burst, props.timeWindowFilter]);

  const loading = sameDayLoading || burstLoading;

  if (loading) {
    return (
      <div className="rounded-2xl border-2 border-violet-200/50 bg-violet-50/40 dark:bg-violet-950/20 p-8 mb-10">
        <div className="flex flex-col items-center gap-3 text-center text-muted-foreground">
          <Loader2 className="w-9 h-9 animate-spin text-violet-600" />
          <p className="font-medium text-foreground">Loading pattern highlights…</p>
          <p className="text-sm max-w-md leading-relaxed">
            We’re looking for busy filing days and busy months. This helps you spot when disclosures bunch together—often
            around register deadlines.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 mb-12">
      <SupportiveSection
        variant="vivid"
        kicker="Patterns — the story behind the dates"
        title="When disclosures bunch together"
        whyWeShowThis="Registers and commissions often see bursts of activity: many people file on the same day after a reminder, or several entries land in the same month. We surface two views: same-day clusters (everything that shares a calendar date) and rolling 30-day peaks (the busiest month-long windows). These views only describe dates in the public record. They do not suggest cause, motive or wrongdoing."
        howToRead="High / medium / low counts describe our internal evidence bands (how tightly each row maps to source material)—not whether someone did something wrong. Follow the Sample links to read the actual records."
      >
        <p className="text-sm text-muted-foreground leading-relaxed">
          Tip: cross-check with the timeline above. A big cluster on one day is normal around publication cycles.
        </p>
      </SupportiveSection>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-8">
        <SupportiveSection
          variant="warm"
          kicker="Same calendar day"
          title="Same-day clusters"
          whyWeShowThis="If multiple qualifying records share the exact **publication or filing date**, we group them. Seeing five donations on the same day might mean a batch update, a deadline, or coincidence—we show the fact so you can explore."
          howToRead="Each card is one date. The count is how many records matched. Open Sample to jump to real record pages."
        >
          {!sameDayClusters.length ? (
            <EmptyState
              title="No clusters in this window"
              description="Widen the time filter or include more record types to see same-day groupings."
            />
          ) : (
            <ul className="space-y-4">
              {sameDayClusters.map((c) => (
                <li
                  key={c.dateKey}
                  className="rounded-2xl border-2 border-amber-100 bg-gradient-to-br from-white to-amber-50/30 dark:from-card dark:to-amber-950/15 p-4 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-lg font-bold text-foreground">
                        {c.count} record{c.count === 1 ? "" : "s"} on {c.dateKey}
                      </div>
                      <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                        On this day, several disclosures landed together.{" "}
                        <span className="font-medium text-foreground">Evidence mix:</span> {c.evidence.high} marked high
                        confidence, {c.evidence.medium} medium, {c.evidence.low} lower—based on how well each row ties
                        back to source extracts, not on guilt or innocence.
                      </p>
                    </div>
                    <Badge className="shrink-0 bg-amber-100 text-amber-900 border-amber-200">Cluster</Badge>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {c.recordIds.slice(0, 5).map((id) => (
                      <Link
                        key={id}
                        href={getRecordRoute(id)}
                        className="inline-flex items-center rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary hover:bg-primary/20"
                      >
                        Open record #{id}
                      </Link>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SupportiveSection>

        <SupportiveSection
          variant="calm"
          kicker="Rolling window"
          title="30-day windows with the most records"
          whyWeShowThis="Imagine a 30-day window sliding along the timeline. We count how many records fall inside each window and list the windows with the most records. This only describes when records were filed or dated; it often reflects reporting deadlines or data releases and does not suggest anything about why."
          howToRead="The date range is the window boundaries. Count = records inside. Same evidence legend as clusters: high / medium / low is about data lineage quality in our app."
        >
          {!peakWindows.length ? (
            <EmptyState title="No 30-day windows to show" description="Try all time or a broader record-type filter." />
          ) : (
            <ul className="space-y-4">
              {peakWindows.map((w, i) => (
                <li
                  key={`${w.windowStart}-${w.windowEnd}-${i}`}
                  className="rounded-2xl border-2 border-sky-100 bg-gradient-to-br from-white to-sky-50/40 dark:from-card dark:to-sky-950/20 p-4 shadow-sm"
                >
                  <div className="text-lg font-bold text-foreground">
                    {w.count} records between {w.windowStart} and {w.windowEnd}
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                    Records in this window by evidence level:{" "}
                    <strong className="text-foreground">{w.evidence.high}</strong> high,{" "}
                    <strong className="text-foreground">{w.evidence.medium}</strong> medium,{" "}
                    <strong className="text-foreground">{w.evidence.low}</strong> low confidence bands.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {w.recordIds.slice(0, 5).map((id) => (
                      <Link
                        key={id}
                        href={getRecordRoute(id)}
                        className="inline-flex items-center rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary hover:bg-primary/20"
                      >
                        Open record #{id}
                      </Link>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SupportiveSection>
      </div>

      <div className="flex items-start gap-3 rounded-2xl border-2 border-violet-200/60 bg-violet-50/50 dark:bg-violet-950/25 p-4">
        <Heart className="w-5 h-5 text-violet-600 shrink-0 mt-0.5" />
        <p className="text-sm leading-relaxed text-foreground/90">
          Patterns can feel intense. They’re only summaries of <strong>public data we’ve already linked</strong>. If
          something worries you, read the source documents—and remember silence in the data usually just means silence in
          the register, not proof of anything hidden.
        </p>
      </div>
    </div>
  );
}
