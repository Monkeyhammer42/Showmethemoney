import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, Badge, EmptyState } from "@/components/shared";
import { Loader2 } from "lucide-react";
import { formatRecordTypeLabel } from "@/lib/format";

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
      return "bg-blue-500";
    case "travel":
      return "bg-purple-500";
    case "appg_officer":
      return "bg-orange-500";
    case "appg_support":
      return "bg-pink-500";
    default:
      return "bg-slate-400";
  }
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
      <Card className="p-5 mb-10">
        <div className="flex items-center gap-3 text-muted-foreground">
          <Loader2 className="w-5 h-5 animate-spin" />
          <div>Loading timeline analysis...</div>
        </div>
      </Card>
    );
  }

  const allRecordTypes = Array.from(
    new Set((roleSwitching?.buckets ?? []).flatMap((b) => Object.keys(b.counts ?? {}))),
  ).sort();

  return (
    <Card className="p-5 mb-10">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-sm font-semibold text-foreground">Timeline analysis</div>
          <div className="mt-1 text-xs text-muted-foreground">
            Role switching, temporal gaps, and filing timing (descriptive).
          </div>
        </div>
        <div className="flex flex-col items-end gap-2">
          <button
            onClick={() => setShowOverlay((v) => !v)}
            className="px-3 py-1 rounded-full border text-xs transition-colors bg-background hover:bg-slate-50"
          >
            {showOverlay ? "Hide overlay timeline" : "Show overlay timeline"}
          </button>
          <Badge variant="neutral">v2</Badge>
        </div>
      </div>

      {showOverlay && overlay && (
        <div className="mt-5 rounded-xl border border-border/50 p-4 bg-card">
          <div className="text-sm font-medium text-foreground">Overlay: raw ingestion vs extracted record dates</div>
          {!overlay.events.length ? (
            <div className="mt-3 text-sm text-muted-foreground">No overlay events found.</div>
          ) : (
            <div className="mt-3 space-y-2">
              {overlay.events.slice().sort((a, b) => a.date.localeCompare(b.date)).map((e, idx) => (
                <div key={`${e.kind}-${e.recordId}-${idx}`} className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs text-muted-foreground">
                      {e.kind === "record" ? "Extracted record" : "Raw ingestion"}
                      {" · "}
                      {e.kind === "record" ? formatRecordTypeLabel(e.recordType) : `rawRow #${e.rawRowId}`}
                    </div>
                    {e.kind === "record" && <div className="text-sm font-medium truncate">{e.title}</div>}
                  </div>
                  <Badge variant="outline" className="bg-white">
                    {e.dateKey}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="mt-5 grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <div className="text-sm font-medium text-foreground mb-3">Entity role switching (by record type)</div>
          {!roleSwitching?.buckets?.length ? (
            <EmptyState title="No role switching data" description="Nothing matched your filters." />
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                {allRecordTypes.map((rt) => (
                  <div key={rt} className="inline-flex items-center gap-2">
                    <span className={`inline-block w-2.5 h-2.5 rounded ${recordTypeColor(rt)}`} />
                    <span className="whitespace-nowrap">{formatRecordTypeLabel(rt)}</span>
                  </div>
                ))}
              </div>
              <div className="space-y-2">
                {roleSwitching.buckets.map((b) => {
                  const total = Object.values(b.counts ?? {}).reduce((a, n) => a + n, 0);
                  return (
                    <div key={b.bucketKey} className="flex items-center gap-3">
                      <div className="w-20 text-xs text-muted-foreground shrink-0">{b.bucketKey}</div>
                      <div className="flex-1 h-3 rounded bg-slate-100 overflow-hidden border border-border/50">
                        <div className="flex h-full">
                          {allRecordTypes.map((rt) => {
                            const count = b.counts?.[rt] ?? 0;
                            const width = total ? (count / total) * 100 : 0;
                            return (
                              <div
                                key={rt}
                                className={`${recordTypeColor(rt)} h-full`}
                                style={{ width: `${width}%` }}
                                title={`${formatRecordTypeLabel(rt)}: ${count}`}
                              />
                            );
                          })}
                        </div>
                      </div>
                      <div className="w-12 text-right text-xs text-muted-foreground shrink-0">{total}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div>
          <div className="text-sm font-medium text-foreground mb-3">Largest temporal gaps</div>
          {!temporalGaps?.gaps?.length ? (
            <EmptyState title="No gap data" description="Nothing matched your filters." />
          ) : (
            <ul className="space-y-3">
              {temporalGaps.gaps.map((g) => (
                <li key={g.recordType} className="rounded-lg border border-border/50 p-3">
                  <div className="text-sm font-medium">{formatRecordTypeLabel(g.recordType)}</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    Occurrences: {g.occurrences}
                  </div>
                  {g.largestGapDays != null && g.largestGap ? (
                    <div className="mt-2 text-sm font-semibold">
                      Gap: {g.largestGapDays}d <span className="text-xs text-muted-foreground">({g.largestGap.from} → {g.largestGap.to})</span>
                    </div>
                  ) : (
                    <div className="mt-2 text-sm text-muted-foreground">Not enough data for gaps.</div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-border/50 p-4 bg-card">
        <div className="text-sm font-medium text-foreground">Filing behaviour (raw created_at vs record date)</div>
        <div className="mt-2 text-xs text-muted-foreground">
          Sample records: {filing?.sampleCount ?? 0}
        </div>
        {filing?.medianLagDays != null ? (
          <div className="mt-2 text-lg font-semibold">
            Median lag: {filing.medianLagDays} day{filing.medianLagDays === 1 ? "" : "s"}
          </div>
        ) : (
          <div className="mt-2 text-sm text-muted-foreground">Not enough data to estimate lag.</div>
        )}
        <div className="mt-3 space-y-2">
          {Object.entries(filing?.buckets ?? {}).map(([k, v]) => (
            <div key={k} className="flex items-center gap-3">
              <div className="w-28 text-xs text-muted-foreground">{k}</div>
              <div className="flex-1 h-2 rounded bg-slate-100 overflow-hidden border border-border/50">
                <div
                  className="h-full bg-emerald-500"
                  style={{
                    width: `${filing.sampleCount ? (v / filing.sampleCount) * 100 : 0}%`,
                  }}
                />
              </div>
              <div className="w-10 text-right text-xs text-muted-foreground">{v}</div>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

