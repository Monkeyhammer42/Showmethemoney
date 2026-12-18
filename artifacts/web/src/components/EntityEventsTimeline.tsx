import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, Loader2 } from "lucide-react";
import { Badge, Card } from "@/components/shared";
import { isRangeActive, type DateRange } from "@/components/DateRangeFilter";
import { formatDate } from "@/lib/format";

type EntityEvent = {
  key: string;
  date: string;
  eventType: string;
  label: string;
  detail: string | null;
  sourceName: string;
  sourceUrl: string | null;
  directness: "direct" | "inferred";
  directnessNote: string | null;
};

const INITIAL = 25;

function inRange(d: string, range: DateRange): boolean {
  const from = range.from || undefined;
  const to = range.to || undefined;
  if (from && d < from) return false;
  if (to && d > to) return false;
  return true;
}

/**
 * Dated events (roles began/ended, House membership, company and officer dates) for a profile.
 * Every event links to its public source; inferred links are labelled.
 */
export function EntityEventsTimeline({
  entityType,
  slug,
  range,
}: {
  entityType: "person" | "organisation";
  slug: string;
  range: DateRange;
}) {
  const [showAll, setShowAll] = React.useState(false);
  const base = entityType === "person" ? "people" : "organisations";
  const { data, isLoading, isError } = useQuery({
    queryKey: ["entity-events", entityType, slug],
    queryFn: async () => {
      const res = await fetch(`/api/${base}/${encodeURIComponent(slug)}/events`);
      if (res.status === 404) return [] as EntityEvent[];
      if (!res.ok) throw new Error(res.statusText);
      return ((await res.json()) as { events: EntityEvent[] }).events;
    },
    enabled: slug.length > 0,
    staleTime: 5 * 60 * 1000,
  });

  const events = (data ?? []).filter((e) => inRange(e.date, range));
  const visible = showAll ? events : events.slice(0, INITIAL);

  return (
    <Card className="p-5 mb-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold">Events</h3>
        {isRangeActive(range) && <Badge variant="neutral">Within selected dates</Badge>}
      </div>
      <p className="text-sm text-muted-foreground mt-1">
        Things that occurred on a given date, from official registers. Newest first.
      </p>

      {isLoading && (
        <p className="mt-3 text-sm flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Loading events…
        </p>
      )}
      {isError && <p className="mt-3 text-sm">Events could not be loaded.</p>}
      {data && events.length === 0 && (
        <p className="mt-3 text-sm">
          {data.length === 0 ? "No dated events in our data yet." : "No events in the selected dates."}
        </p>
      )}

      {visible.length > 0 && (
        <ol className="mt-4 border-l-2 border-[#b1b4b6] pl-4 space-y-3">
          {visible.map((e) => (
            <li key={e.key} className="relative">
              <span aria-hidden="true" className="absolute -left-[1.4rem] top-1.5 w-2.5 h-2.5 bg-[#0a4fc4] border-2 border-white" />
              <p className="text-sm">
                <span className="font-bold">Occurred on {formatDate(e.date)}:</span> {e.label}
                {e.detail ? ` — ${e.detail}` : ""}
              </p>
              <p className="text-xs mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                {e.sourceUrl ? (
                  <a href={e.sourceUrl} target="_blank" rel="noreferrer" className="link inline-flex items-center gap-1">
                    {e.sourceName}
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    <span className="sr-only">(opens in new tab)</span>
                  </a>
                ) : (
                  <span>{e.sourceName}</span>
                )}
                {e.directness === "inferred" ? (
                  <Badge variant="warning">{e.directnessNote ?? "Inferred link"}</Badge>
                ) : (
                  <span>Official record</span>
                )}
              </p>
            </li>
          ))}
        </ol>
      )}

      {events.length > INITIAL && (
        <button type="button" className="btn-bevel mt-4" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
          {showAll ? "Show fewer events" : `Show all ${events.length} events`}
        </button>
      )}
    </Card>
  );
}

/** Download every published record on a profile as a CSV spreadsheet. */
export function DownloadRecordsCsv({ entityType, slug }: { entityType: "person" | "organisation"; slug: string }) {
  const base = entityType === "person" ? "people" : "organisations";
  return (
    <a
      href={`/api/${base}/${encodeURIComponent(slug)}/records.csv`}
      className="btn-bevel inline-flex items-center gap-2 no-underline"
      download
    >
      Download records (CSV spreadsheet)
    </a>
  );
}
