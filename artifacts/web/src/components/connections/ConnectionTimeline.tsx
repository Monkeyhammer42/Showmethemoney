import { shortDate } from "@/lib/format";
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowRight, Download, Loader2, Minus } from "lucide-react";
import { getRecordRoute } from "@/lib/routes";
import { SwimLegend, SwimlaneTimeline, type SwimKind } from "@/components/SwimlaneTimeline";
import { downloadCsv, fetchTimeline, formatAmount, type ConnectionNode, type TimelineEvent } from "@/lib/connections";
import { InferredTag, NodeName } from "./LinkFacts";
import { NodePicker } from "./NodePicker";

function monthKey(d: string | null) {
  if (!d) return "No date given";
  const dt = new Date(d);
  return Number.isNaN(dt.getTime()) ? d : dt.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}
function dayText(d: string | null) {
  if (!d) return "";
  const dt = new Date(d);
  return Number.isNaN(dt.getTime()) ? d : shortDate(dt);
}

/** The sentence for one record, with names in the right order. */
function Sentence({ e, centre }: { e: TimelineEvent; centre: ConnectionNode }) {
  if (e.direction === "none" || !e.verb) {
    return (
      <>
        <Minus className="mt-0.5 h-4 w-4 shrink-0 text-[#505a5f]" aria-hidden="true" />
        <span>
          {e.label}: <strong>{centre.name}</strong> and <NodeName node={e.other} />
        </span>
      </>
    );
  }
  const [a, b] = e.direction === "out" ? [centre, e.other] : [e.other, centre];
  return (
    <>
      <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-[#1d70b8]" aria-hidden="true" />
      <span>
        <NodeName node={a} className={a.key === centre.key ? undefined : "link break-words"} /> {e.verb} <NodeName node={b} className={b.key === centre.key ? undefined : "link break-words"} />
        <span className="text-[#505a5f]"> ({e.label})</span>
      </span>
    </>
  );
}

/** The kind of mark the timeline picture uses, from the record's label. */
function swimKind(label: string): SwimKind {
  if (/^Donation/.test(label)) return "money";
  if (label === "Public contract") return "contract";
  if (/^Ministerial/.test(label)) return "contact";
  if (/^(Employment|Payments? for work|Regular payments)/.test(label)) return "work";
  if (/^(Gift|Travel)/.test(label)) return "gift";
  return "declared";
}

/**
 * Every record of one name in date order, newest first, grouped by month. Can be narrowed
 * to the records shared with one other name, to see two names' records side by side.
 */
export function ConnectionTimeline({ start }: { start: ConnectionNode }) {
  const [withNode, setWithNode] = React.useState<ConnectionNode | null>(null);
  const [kind, setKind] = React.useState("");
  React.useEffect(() => {
    setWithNode(null);
    setKind("");
  }, [start.key]);
  const q = useQuery({
    queryKey: ["timeline", start.key, withNode?.key ?? null],
    queryFn: () => fetchTimeline(start.key, withNode?.key),
    staleTime: 5 * 60_000,
  });

  const kinds = React.useMemo(() => [...new Set((q.data?.events ?? []).map((e) => e.label))].sort(), [q.data]);
  const events = (q.data?.events ?? []).filter((e) => !kind || e.label === kind);
  const groups: [string, TimelineEvent[]][] = [];
  for (const e of events) {
    const m = monthKey(e.date);
    if (!groups.length || groups[groups.length - 1][0] !== m) groups.push([m, []]);
    groups[groups.length - 1][1].push(e);
  }

  const csv = () =>
    downloadCsv(
      `timeline-of-${(start.slug ?? start.key).replace(/[^a-z0-9-]+/gi, "-")}.csv`,
      ["Date", "From", "What", "To", "Kind", "Amount stated (GBP)", "Inferred", "Source", "Record id"],
      events.map((e) => {
        const [a, b] = e.direction === "in" ? [e.other.name, start.name] : [start.name, e.other.name];
        return [e.date, a, e.verb ?? "named together with", b, e.label, e.amount, e.inferred ? "yes" : "no", e.source, e.recordId];
      }),
    );

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <NodePicker id="timeline-with" label="Only records shared with (optional)" value={withNode} onChange={setWithNode} />
        <div>
          <label htmlFor="timeline-kind" className="text-sm font-bold">
            Kind of record
          </label>
          <select id="timeline-kind" className="mt-1 block w-full border-2 border-[#0b0c0c] bg-white p-2 text-sm" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">All kinds</option>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </div>
      </div>

      {q.isLoading && (
        <p className="flex items-center gap-2 text-sm text-[#505a5f]" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
        </p>
      )}
      {q.isError && (
        <p className="text-sm text-[#942514]" role="alert">
          Could not load the timeline.
        </p>
      )}
      {q.data && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-[#3f474b]" role="status">
              {events.length} record{events.length === 1 ? "" : "s"}
              {withNode ? ` shared by ${start.name} and ${withNode.name}` : ` of ${start.name}`}, newest first.
              {q.data.truncated ? " Only the most recent records are shown." : ""}
            </p>
            {events.length > 0 && (
              <button type="button" className="btn-bevel !py-1 text-sm" onClick={csv}>
                <Download className="h-4 w-4" aria-hidden="true" /> Download as CSV
              </button>
            )}
          </div>
          {events.length > 0 && (
            <div className="border border-[#b1b4b6] bg-white p-3">
              <div className="mb-3">
                <SwimLegend kinds={[...new Set(events.map((e) => swimKind(e.label)))]} />
              </div>
              <SwimlaneTimeline
                caption={withNode ? `Records shared by ${start.name} and ${withNode.name}` : `Records of ${start.name}`}
                lanes={[{ key: "one", label: withNode ? `${start.name} and ${withNode.name}` : start.name }]}
                events={events.map((e) => ({ recordId: e.recordId, date: e.date, kind: swimKind(e.label), lane: "one", title: `${e.label}: ${e.title}`, amount: e.amount, inferred: e.inferred }))}
              />
            </div>
          )}
          {events.length === 0 ? (
            <p className="text-sm text-[#505a5f]">No records{withNode ? " name both of these" : ""}.</p>
          ) : (
            <ol className="space-y-4 border-l-4 border-[#1d70b8] pl-4">
              {groups.map(([m, list]) => (
                <li key={m}>
                  <h3 className="text-base font-bold">{m}</h3>
                  <ul className="mt-1 space-y-2">
                    {list.map((e, i) => (
                      <li key={`${e.recordId}-${i}`} className={"bg-white p-2 text-sm border " + (e.inferred ? "border-dashed border-[#6f4d00]" : "border-[#b1b4b6]")}>
                        <p className="text-xs text-[#505a5f]">{e.date ? `Occurred on ${dayText(e.date)}` : "No date given"}</p>
                        <p className="flex gap-2 break-words">
                          <Sentence e={e} centre={start} />
                        </p>
                        <p className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-[#505a5f]">
                          {e.amount != null && <span className="font-bold text-[#0b0c0c]">{formatAmount(e.amount)} stated</span>}
                          {e.inferred && <InferredTag />}
                          {e.source && <span>Source: {e.source}</span>}
                          <Link href={getRecordRoute(e.recordId)} className="link py-1">
                            Record {e.recordId}
                          </Link>
                        </p>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          )}
          <p className="text-xs text-[#505a5f]">Records near each other in time are only shown in date order. This does not suggest that one led to another, or any wrongdoing.</p>
        </>
      )}
    </div>
  );
}
