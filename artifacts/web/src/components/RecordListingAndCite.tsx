import * as React from "react";
import { useQuery } from "@tanstack/react-query";

type Listing = { firstSeen: string | null; lastSeen: string | null; stillListed: boolean };

const fmt = (d: string | null) =>
  d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "unknown";

/**
 * Two small facts for a record: whether its source still lists it (with first/last seen dates),
 * and a ready-made citation with a stable link.
 */
export function RecordListingAndCite({ id, title, sourceName }: { id: number; title: string; sourceName: string }) {
  const { data } = useQuery({
    queryKey: ["record-listing", id],
    queryFn: async () => {
      const res = await fetch(`/api/records/${id}/listing`);
      if (!res.ok) return null;
      return (await res.json()) as Listing;
    },
  });
  const [copied, setCopied] = React.useState(false);
  const url = `${window.location.origin}/records/${id}`;
  const today = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const citation = `"${title}". UK Political Interests Tracker, record ${id}. Source: ${sourceName}. ${url} (accessed ${today}).`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(citation);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <>
      {data && (
        <section aria-labelledby="listing-h">
          <h3 id="listing-h" className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-2">
            On the source
          </h3>
          {data.stillListed ? (
            <p className="text-sm text-[#0b0c0c]">
              Still listed when last checked on {fmt(data.lastSeen)}. First recorded here on {fmt(data.firstSeen)}.
            </p>
          ) : (
            <p className="text-sm text-[#0b0c0c] border-l-4 border-[#505a5f] pl-3">
              No longer listed by the source. It was listed from {fmt(data.firstSeen)} (first recorded here) until at least{" "}
              {fmt(data.lastSeen)}. Kept here as a historical record.
            </p>
          )}
        </section>
      )}
      <section aria-labelledby="cite-h">
        <h3 id="cite-h" className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-2">
          Cite this record
        </h3>
        <p className="text-sm break-words bg-[#f3f2f1] border border-[#b1b4b6] p-2">{citation}</p>
        <button type="button" className="btn-bevel !py-1 text-sm mt-2" onClick={copy}>
          Copy citation
        </button>
        <span className="ml-2 text-sm" role="status" aria-live="polite">
          {copied ? "Copied" : ""}
        </span>
      </section>
    </>
  );
}
