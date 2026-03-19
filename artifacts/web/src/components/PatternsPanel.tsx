import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, Badge, EmptyState } from "@/components/shared";
import { Loader2 } from "lucide-react";
import { Link } from "wouter";
import { getRecordRoute } from "@/lib/routes";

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
      // appg officer/support are the remaining record types in this schema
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
      // Backend parser is tolerant; if it doesn't understand the comma list, it still works for "all"/single.
      // For now we pass recordTypes as a comma string for compatibility.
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
      <Card className="p-5 mb-10">
        <div className="flex items-center gap-3 text-muted-foreground">
          <Loader2 className="w-5 h-5 animate-spin" />
          <div>Loading patterns...</div>
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-5 mb-10">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-sm font-semibold text-foreground">Patterns</div>
          <div className="mt-1 text-xs text-muted-foreground">
            Same-day clusters and burst activity (descriptive).
          </div>
        </div>
        <Badge variant="neutral">v1</Badge>
      </div>

      <div className="mt-5 grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div>
          <div className="text-sm font-medium text-foreground">Same-day clusters</div>
          <div className="mt-3">
            {!sameDayClusters.length ? (
              <EmptyState title="No same-day clusters" description="Nothing matched your current filters." />
            ) : (
              <ul className="space-y-3">
                {sameDayClusters.map((c) => (
                  <li key={c.dateKey} className="rounded-lg border border-border/50 p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold">
                          {c.count} record{c.count === 1 ? "" : "s"} on {c.dateKey}
                        </div>
                        <div className="text-xs text-muted-foreground mt-1">
                          Evidence mix: {c.evidence.high} high · {c.evidence.medium} medium · {c.evidence.low} low
                        </div>
                      </div>
                      <div className="shrink-0">
                        <Badge variant="outline" className="bg-white">
                          Cluster
                        </Badge>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap gap-2">
                      {c.recordIds.slice(0, 3).map((id) => (
                        <Link
                          key={id}
                          href={getRecordRoute(id)}
                          className="text-xs font-medium text-primary hover:underline"
                        >
                          Sample
                        </Link>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div>
          <div className="text-sm font-medium text-foreground">Burst activity (rolling 30 days)</div>
          <div className="mt-3">
            {!peakWindows.length ? (
              <EmptyState title="No burst peaks" description="Nothing matched your current filters." />
            ) : (
              <ul className="space-y-3">
                {peakWindows.map((w) => (
                  <li key={`${w.windowStart}-${w.windowEnd}`} className="rounded-lg border border-border/50 p-3">
                    <div className="text-sm font-semibold">
                      Peak: {w.count} records ({w.windowStart} → {w.windowEnd})
                    </div>
                    <div className="text-xs text-muted-foreground mt-1">
                      Evidence mix: {w.evidence.high} high · {w.evidence.medium} medium · {w.evidence.low} low
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {w.recordIds.slice(0, 3).map((id) => (
                        <Link
                          key={id}
                          href={getRecordRoute(id)}
                          className="text-xs font-medium text-primary hover:underline"
                        >
                          Sample
                        </Link>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

