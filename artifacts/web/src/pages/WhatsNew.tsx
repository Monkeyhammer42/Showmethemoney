import * as React from "react";
import { Link, useSearch, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Newspaper } from "lucide-react";
import { Container, PageIntro, Badge, EmptyState, Window } from "@/components/shared";
import { DataFreshness } from "@/components/DataFreshness";
import { formatDate, formatMoney, formatRecordTypeLabel, formatReviewStatusLabel } from "@/lib/format";
import { getEntityRouteFromParts, getRecordRoute } from "@/lib/routes";

type Item = {
  id: number;
  title: string;
  recordType: string;
  date: string | null;
  addedAt: string;
  amount: string | null;
  reviewStatus: string;
  directness: string;
  sourceName: string;
  entityName: string | null;
  entitySlug: string | null;
  entityType: string | null;
};

type Response = {
  items: Item[];
  total: number;
  since: string;
  counts: { records: number; people: number; organisations: number; roles: number };
};

const PERIODS = [
  { days: 7, label: "Last 7 days" },
  { days: 30, label: "Last 30 days" },
  { days: 90, label: "Last 90 days" },
];

const TYPES = [
  { value: "", label: "All record types" },
  { value: "donation", label: "Donations" },
  { value: "interest", label: "Declared interests" },
  { value: "travel", label: "Travel" },
  { value: "appg_officer", label: "APPG officers" },
  { value: "appg_support", label: "APPG support" },
  { value: "contract", label: "Public contracts" },
  { value: "business_appointment", label: "Business appointment advice" },
  { value: "meeting", label: "Ministerial meetings" },
];

export default function WhatsNew() {
  const search = useSearch();
  const [, navigate] = useLocation();
  const params = new URLSearchParams(search);
  const days = [7, 30, 90].includes(Number(params.get("days"))) ? Number(params.get("days")) : 7;
  const recordType = params.get("type") ?? "";
  const page = Math.max(1, Number(params.get("page")) || 1);

  const setParam = (k: string, v: string) => {
    const next = new URLSearchParams(search);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k !== "page") next.delete("page");
    const qs = next.toString();
    navigate(`/whats-new${qs ? `?${qs}` : ""}`);
  };

  const { data, isLoading, isError } = useQuery({
    queryKey: ["whats-new", days, recordType, page],
    queryFn: async () => {
      const q = new URLSearchParams({ days: String(days), page: String(page) });
      if (recordType) q.set("recordType", recordType);
      const res = await fetch(`/api/whats-new?${q.toString()}`);
      if (!res.ok) throw new Error(res.statusText);
      return (await res.json()) as Response;
    },
  });

  const totalPages = data ? Math.max(1, Math.ceil(data.total / 50)) : 1;

  return (
    <Container className="py-10">
      <PageIntro
        title="What's new"
        description="Records added to this site recently, newest first. Ordered by when we added them, not by size or importance."
      />

      <div className="flex flex-wrap gap-4 items-end mb-6">
        <div>
          <label htmlFor="wn-period" className="block font-bold mb-1">Added in</label>
          <select
            id="wn-period"
            value={days}
            onChange={(e) => setParam("days", e.target.value === "7" ? "" : e.target.value)}
            className="border-2 border-[#0b0c0c] bg-white px-3 py-2"
          >
            {PERIODS.map((p) => (
              <option key={p.days} value={p.days}>{p.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="wn-type" className="block font-bold mb-1">Record type</label>
          <select
            id="wn-type"
            value={recordType}
            onChange={(e) => setParam("type", e.target.value)}
            className="border-2 border-[#0b0c0c] bg-white px-3 py-2"
          >
            {TYPES.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
        </div>
      </div>

      {data && (
        <p className="mb-6" aria-live="polite">
          Since {formatDate(data.since)}: <strong>{data.counts.records.toLocaleString("en-GB")}</strong> records,{" "}
          <strong>{data.counts.people.toLocaleString("en-GB")}</strong> people,{" "}
          <strong>{data.counts.organisations.toLocaleString("en-GB")}</strong> organisations and{" "}
          <strong>{data.counts.roles.toLocaleString("en-GB")}</strong> roles were added.
          {recordType && ` Showing ${data.total.toLocaleString("en-GB")} matching records.`}
        </p>
      )}

      {isLoading && (
        <p className="flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Loading…
        </p>
      )}
      {isError && <p className="text-[#d4351c] font-bold">Could not load recent records. Try again later.</p>}
      {data && data.items.length === 0 && (
        <EmptyState icon={Newspaper} title="Nothing added in this period" description="Try a longer period." />
      )}

      {data && data.items.length > 0 && (
        <ul className="space-y-3">
          {data.items.map((r) => (
            <li key={r.id} className="bg-white border border-[#b1b4b6] border-l-4 border-l-[#0a4fc4] p-4">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <Badge variant="neutral">{formatRecordTypeLabel(r.recordType)}</Badge>
                <Badge variant={r.directness === "inferred" ? "warning" : "outline"}>
                  {r.directness === "inferred" ? "Inferred link" : "Official record"}
                </Badge>
                <span className="text-sm text-muted-foreground">{formatReviewStatusLabel(r.reviewStatus)}</span>
              </div>
              <h2 className="font-bold text-lg">
                <Link href={getRecordRoute(r.id)} className="link">{r.title}</Link>
              </h2>
              <p className="text-sm mt-1 flex flex-wrap gap-x-4 gap-y-1">
                <span>Occurred on: {r.date ? formatDate(r.date) : "Date not publicly available"}</span>
                {r.amount && <span>Amount: {formatMoney(r.amount)}</span>}
                <span>Added: {formatDate(r.addedAt)}</span>
                <span>Source: {r.sourceName}</span>
              </p>
              {r.entityName && r.entitySlug && (
                <p className="text-sm mt-1">
                  Linked to{" "}
                  <Link href={getEntityRouteFromParts(r.entityType, r.entitySlug)} className="link">
                    {r.entityName}
                  </Link>
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      {data && totalPages > 1 && (
        <nav className="flex items-center gap-4 mt-6" aria-label="Pages">
          {page > 1 && (
            <button type="button" className="btn-bevel" onClick={() => setParam("page", String(page - 1))}>
              Previous page
            </button>
          )}
          <span>Page {page} of {totalPages}</span>
          {page < totalPages && (
            <button type="button" className="btn-bevel" onClick={() => setParam("page", String(page + 1))}>
              Next page
            </button>
          )}
        </nav>
      )}

      <Window id="wn-fresh" title="When each source was last updated" className="mt-10" headingLevel={2}>
        <DataFreshness />
      </Window>
    </Container>
  );
}
