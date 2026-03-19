import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, Badge, EmptyState } from "@/components/shared";
import { Loader2, Heart } from "lucide-react";
import { formatRecordTypeLabel } from "@/lib/format";
import { SupportiveSection, ExplainedStat } from "@/components/SupportiveSection";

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

function recordTypeColor(recordType: string) {
  switch (recordType) {
    case "donation":
      return "bg-emerald-500";
    case "interest":
      return "bg-sky-500";
    case "travel":
      return "bg-violet-500";
    case "appg_officer":
      return "bg-orange-500";
    case "appg_support":
      return "bg-pink-500";
    default:
      return "bg-slate-400";
  }
}

/** Turn API bucket keys into readable labels */
function humanizeLagBucket(key: string): string {
  const k = key.toLowerCase().replace(/\s/g, "");
  if (k.includes("same") || k === "0" || k === "0d") return "Same day (0 days apart)";
  if (k.match(/^1[-–]?7/)) return "1–7 days between ingest and disclosure date";
  if (k.match(/^8[-–]?14/)) return "8–14 days";
  if (k.match(/^15[-–]?30/)) return "15–30 days";
  if (k.match(/^31/)) return "31+ days";
  if (k.includes("negative")) return "Record dated before we ingested (backfill / correction)";
  return key.replace(/_/g, " ");
}

export function TimelineAnalyticsV2(props: {
  entityType: EntityType;
  entityId: number;
  recordTypeFilter: RecordTypeFilter;
  timeWindowFilter: TimeWindowFilter;
}) {
  const [showOverlay, setShowOverlay] = React.useState(false);
  const recordTypes = getRecordTypes(props.recordTypeFilter);
  const recordTypesParam = recordTypes ? recordTypes.join(",") : undefined;

  const { data: roleSwitching, isLoading: roleLoading } = useQuery({
    queryKey: ["role-switching-v2", props.entityType, props.entityId, props.recordTypeFilter, props.timeWindowFilter],
    enabled: props.entityId > 0,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const url = new URL(
        `/api/analytics/role-switching?entityType=${encodeURIComponent(props.entityType)}&entityId=${props.entityId}&timeWindow=${encodeURIComponent(
          props.timeWindowFilter,
        )}&limitBuckets=18`,
        window.location.origin,
      );
      if (recordTypesParam) url.searchParams.set("recordTypes", recordTypesParam);
      const res = await fetch(url.toString());
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return res.json() as Promise<{
        buckets: Array<{ bucketKey: string; counts: Record<string, number> }>;
      }>;
    },
  });

  const { data: temporalGaps, isLoading: gapsLoading } = useQuery({
    queryKey: ["temporal-gaps-v2", props.entityType, props.entityId, props.recordTypeFilter, props.timeWindowFilter],
    enabled: props.entityId > 0,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const url = new URL(
        `/api/analytics/temporal-gaps?entityType=${encodeURIComponent(props.entityType)}&entityId=${props.entityId}&timeWindow=${encodeURIComponent(
          props.timeWindowFilter,
        )}&limitPerType=4`,
        window.location.origin,
      );
      if (recordTypesParam) url.searchParams.set("recordTypes", recordTypesParam);
      const res = await fetch(url.toString());
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return res.json() as Promise<{
        gaps: Array<{
          recordType: string;
          occurrences: number;
          largestGapDays: number | null;
          largestGap: { from: string; to: string } | null;
          topGaps: Array<{ from: string; to: string; gapDays: number }>;
        }>;
      }>;
    },
  });

  const { data: filing, isLoading: filingLoading } = useQuery({
    queryKey: ["filing-behaviour-v2", props.entityType, props.entityId, props.recordTypeFilter, props.timeWindowFilter],
    enabled: props.entityId > 0,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const url = new URL(
        `/api/analytics/filing-behaviour?entityType=${encodeURIComponent(props.entityType)}&entityId=${props.entityId}&timeWindow=${encodeURIComponent(
          props.timeWindowFilter,
        )}`,
        window.location.origin,
      );
      if (recordTypesParam) url.searchParams.set("recordTypes", recordTypesParam);
      const res = await fetch(url.toString());
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return res.json() as Promise<{
        sampleCount: number;
        medianLagDays: number | null;
        buckets: Record<string, number>;
      }>;
    },
  });

  const { data: overlay, isLoading: overlayLoading } = useQuery({
    queryKey: ["timeline-combined-v2", props.entityType, props.entityId, props.recordTypeFilter, props.timeWindowFilter, showOverlay],
    enabled: props.entityId > 0 && showOverlay,
    staleTime: 2 * 60 * 1000,
    queryFn: async () => {
      const url = new URL(
        `/api/timeline/combined?entityType=${encodeURIComponent(props.entityType)}&entityId=${props.entityId}&timeWindow=${encodeURIComponent(
          props.timeWindowFilter,
        )}&limit=60`,
        window.location.origin,
      );
      if (recordTypesParam) url.searchParams.set("recordTypes", recordTypesParam);
      const res = await fetch(url.toString());
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return res.json() as Promise<{ events: Array<any> }>;
    },
  });

  const anythingLoading = roleLoading || gapsLoading || filingLoading || overlayLoading;
  if (anythingLoading) {
    return (
      <Card className="p-8 mb-10 insight-panel border-primary/20">
        <div className="flex flex-col items-center gap-4 text-center text-muted-foreground">
          <Loader2 className="w-10 h-10 animate-spin text-primary" />
          <div>
            <p className="font-semibold text-foreground">Crunching the timeline for you…</p>
            <p className="mt-2 text-sm max-w-md mx-auto leading-relaxed">
              We’re pulling role switches, quiet periods, and filing timing. These are <strong>descriptive</strong>{" "}
              charts—here to help you explore, not to score anyone.
            </p>
          </div>
        </div>
      </Card>
    );
  }

  const allRecordTypes = Array.from(
    new Set((roleSwitching?.buckets ?? []).flatMap((b) => Object.keys(b.counts ?? {}))),
  ).sort();

  return (
    <div className="space-y-8 mb-12">
      <SupportiveSection
        variant="vivid"
        kicker="You’re not alone reading this"
        title="Timeline analysis — what you’re looking at"
        whyWeShowThis="Public disclosures arrive at different speeds and in different shapes. This section turns raw dates into four friendly views: how the mix of disclosure types shifts over time, where there were long gaps with no new entries, how quickly rows entered our database compared to their official dates, and (optionally) a raw overlay. Nothing here is a verdict—only context so you can dig into the underlying records with confidence."
        howToRead="Use the time and record-type filters at the top of the profile to narrow what’s included. Empty charts usually mean “no data for this slice,” not an error. When in doubt, open the linked records and sources."
        footnote="All metrics are computed from data already in this app. They can’t capture activity that was never published in the sources we ingest."
      >
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setShowOverlay((v) => !v)}
            className="inline-flex items-center gap-2 rounded-full border-2 border-primary/30 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/15 transition-colors"
          >
            {showOverlay ? "Hide raw date overlay" : "Show raw date overlay"}
          </button>
          <Badge variant="outline" className="text-xs">
            Optional · for transparency nerds
          </Badge>
        </div>
      </SupportiveSection>

      {showOverlay && overlay && (
        <SupportiveSection
          variant="calm"
          kicker="Under the hood"
          title="Ingestion date vs disclosure date"
        whyWeShowThis="Every row has a disclosure date (what the register or commission printed) and a moment when our system first stored it. They’re often the same week—sometimes not (batch jobs, late publishing, corrections). This list lines both up so you can see the full picture."
        howToRead="Extracted record = the dated story you see on a record page. Raw ingestion = when that line hit our database. Big gaps are usually operational, not suspicious."
        >
          {!overlay.events.length ? (
            <p className="text-sm text-muted-foreground">No overlay events for this filter.</p>
          ) : (
            <ul className="space-y-2 rounded-xl border border-border/60 bg-card/50 p-3 max-h-72 overflow-y-auto">
              {overlay.events
                .slice()
                .sort((a, b) => a.date.localeCompare(b.date))
                .map((e, idx) => (
                  <li key={`${e.kind}-${e.recordId}-${idx}`} className="flex items-center justify-between gap-3 py-2 border-b border-border/30 last:border-0">
                    <div className="min-w-0">
                      <div className="text-xs text-muted-foreground">
                        {e.kind === "record" ? "Extracted record date" : "First seen in our import"}
                        {" · "}
                        {e.kind === "record" ? formatRecordTypeLabel(e.recordType) : `Raw row #${e.rawRowId}`}
                      </div>
                      {e.kind === "record" && <div className="text-sm font-medium truncate">{e.title}</div>}
                    </div>
                    <Badge variant="secondary">{e.dateKey}</Badge>
                  </li>
                ))}
            </ul>
          )}
        </SupportiveSection>
      )}

      <SupportiveSection
        variant="warm"
        kicker="Mix over time"
        title="How disclosure types stack up by period"
        whyWeShowThis="Each horizontal bar is a time bucket (for example a month). The coloured stripes show how many donations, interests, travel entries, etc. fell in that window. We call this role switching in a loose sense—the mix of disclosure types changes as life and politics move on."
        howToRead="Wider colour means more of that record type in that period. The number on the right is the total disclosures in the bucket. If you only care about donations, filter the profile timeline to donations first—then this chart reflects that choice."
      >
        {!roleSwitching?.buckets?.length ? (
          <EmptyState
            title="Nothing to chart yet"
            description="Try widening the time window or clearing the record-type filter so more rows qualify."
          />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3 text-xs">
              {allRecordTypes.map((rt) => (
                <div key={rt} className="inline-flex items-center gap-2 rounded-full bg-background/80 px-2 py-1 border border-border/50">
                  <span className={`inline-block w-2.5 h-2.5 rounded-sm ${recordTypeColor(rt)}`} />
                  <span>{formatRecordTypeLabel(rt)}</span>
                </div>
              ))}
            </div>
            <div className="space-y-2">
              {roleSwitching.buckets.map((b) => {
                const total = Object.values(b.counts ?? {}).reduce((a, n) => a + n, 0);
                return (
                  <div key={b.bucketKey} className="flex items-center gap-3">
                    <div className="w-24 text-xs font-medium text-muted-foreground shrink-0">{b.bucketKey}</div>
                    <div className="flex-1 h-4 rounded-lg bg-muted overflow-hidden border border-border/40">
                      <div className="flex h-full">
                        {allRecordTypes.map((rt) => {
                          const count = b.counts?.[rt] ?? 0;
                          const width = total ? (count / total) * 100 : 0;
                          return (
                            <div
                              key={rt}
                              className={`${recordTypeColor(rt)} h-full transition-all`}
                              style={{ width: `${width}%` }}
                              title={`${formatRecordTypeLabel(rt)}: ${count} in this period`}
                            />
                          );
                        })}
                      </div>
                    </div>
                    <div className="w-10 text-right text-xs font-semibold tabular-nums shrink-0">{total}</div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </SupportiveSection>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-8">
        <SupportiveSection
          variant="calm"
          kicker="Quiet stretches"
          title="Longest gaps between disclosures"
        whyWeShowThis="We look at gaps in the calendar: how many days passed with no new row of each type (donations, interests, …) for this profile. A long gap usually means the public registers were quiet—not that nothing happened in real life."
        howToRead="Largest gap is the longest idle stretch we found. Occurrences counts how many separate gaps we measured. Small numbers are normal when someone has few total records."
        >
          {!temporalGaps?.gaps?.length ? (
            <EmptyState title="No gap statistics" description="Not enough dated rows for this filter." />
          ) : (
            <ul className="space-y-3">
              {temporalGaps.gaps.map((g) => (
                <li key={g.recordType} className="rounded-xl border-2 border-border/50 bg-card p-4 shadow-sm">
                  <div className="font-semibold">{formatRecordTypeLabel(g.recordType)}</div>
                  <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                    We found <strong>{g.occurrences}</strong> gap segment{g.occurrences === 1 ? "" : "s"} in the data.
                    {g.largestGapDays != null && g.largestGap ? (
                      <>
                        {" "}
                        The longest quiet spell was <strong>{g.largestGapDays} days</strong> (from {g.largestGap.from}{" "}
                        to {g.largestGap.to}).
                      </>
                    ) : (
                      " Not enough points to measure a meaningful longest gap."
                    )}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </SupportiveSection>

        <SupportiveSection
          variant="warm"
          kicker="Publishing timing"
          title="Median lag — when data landed vs when it says it happened"
        whyWeShowThis="For each row we can compare two timestamps: the official date on the disclosure (e.g. when a donation was made) and when our system first stored that row. The difference is a lag in days. Median lag is the middle value: half the rows arrived in our database faster than this, half slower. Big lags often reflect batch imports, late publishing, or register update cycles—not wrongdoing by the person or org."
        howToRead="The bar chart shows how many rows fell into each lag bucket (e.g. same week vs several weeks out). Sample size tells you how trustworthy the median is—below ~10 rows, treat it as a rough hint only."
          footnote="Evidence bands (high / medium / low) describe how strongly a row is tied to source material in our pipeline—not a moral score."
        >
          <div className="grid gap-4">
            {filing?.medianLagDays != null ? (
              <ExplainedStat
                label="Median lag"
                value={`${filing.medianLagDays} day${filing.medianLagDays === 1 ? "" : "s"}`}
                explanation={`Typical row: disclosure date and database date are about ${filing.medianLagDays} day${
                  filing.medianLagDays === 1 ? "" : "s"
                } apart. That’s the halfway point of the sample—not an average, so outliers don’t skew it as much.`}
              />
            ) : (
              <div className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground leading-relaxed">
                We don’t yet have enough overlapping dates to estimate median lag for this slice. Try **All time** or a broader record-type filter.
              </div>
            )}
            <div>
              <p className="text-sm font-semibold text-foreground mb-2">How rows spread across lag buckets</p>
              <p className="text-xs text-muted-foreground mb-3 leading-relaxed">
                Each row is counted once. The label describes how far apart the disclosure date and our ingest time were.
              </p>
              <div className="space-y-2">
                {Object.entries(filing?.buckets ?? {}).map(([k, v]) => (
                  <div key={k} className="flex items-center gap-3">
                    <div className="w-[min(100%,14rem)] text-xs leading-snug text-muted-foreground shrink-0">
                      {humanizeLagBucket(k)}
                    </div>
                    <div className="flex-1 h-3 rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-primary to-emerald-400"
                        style={{
                          width: `${filing && filing.sampleCount ? (v / filing.sampleCount) * 100 : 0}%`,
                        }}
                      />
                    </div>
                    <div className="w-8 text-right text-xs font-medium tabular-nums">{v}</div>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                Based on <strong>{filing?.sampleCount ?? 0}</strong> records that had both dates available.
              </p>
            </div>
          </div>
        </SupportiveSection>
      </div>

      <div className="flex items-start gap-3 rounded-2xl border-2 border-primary/20 bg-primary/5 p-4 text-sm leading-relaxed">
        <Heart className="w-5 h-5 text-primary shrink-0 mt-0.5" aria-hidden />
        <p>
          <strong className="text-foreground">We built this to support curious readers.</strong> If a chart feels
          confusing, that’s on us—use{" "}
          <a href="/methodology" className="font-semibold text-primary underline underline-offset-2">
            Methodology
          </a>{" "}
          or open individual records to see the original sources.
        </p>
      </div>
    </div>
  );
}
