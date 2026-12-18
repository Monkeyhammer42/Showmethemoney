import * as React from "react";
import { Container, Card, Badge, EmptyState, ReviewStatusBadge } from "@/components/shared";
import { Loader2, AlertCircle } from "lucide-react";
import { formatRecordTypeLabel, formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/format";
import { Link } from "wouter";
import { getRecordRoute } from "@/lib/routes";

type EntityType = "all" | "person" | "organisation" | "appg";

type RecordSummary = {
  id: number;
  title: string;
  recordType: string;
  date: string | null;
  reviewStatus: string;
  directness: string;
  amount: string | null;
  sourceId: number | null;
  sourceName: string | null;
  entityType: string | null;
  entitySlug: string | null;
};

type QueryExecuteResponse = {
  records: RecordSummary[];
  total: number;
  page: number;
  limit: number;
};

export default function QueryBuilder() {
  const [entityFocus, setEntityFocus] = React.useState<EntityType>("all");
  const [recordType, setRecordType] = React.useState<string>("all");
  const [reviewStatus, setReviewStatus] = React.useState<string>("all");
  const [directness, setDirectness] = React.useState<string>("all");
  const [amountMin, setAmountMin] = React.useState<string>("");
  const [amountMax, setAmountMax] = React.useState<string>("");
  const [dateFrom, setDateFrom] = React.useState<string>("");
  const [dateTo, setDateTo] = React.useState<string>("");
  const [sector, setSector] = React.useState<string>("");
  const [limit, setLimit] = React.useState<number>(20);
  const [page, setPage] = React.useState<number>(1);

  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [data, setData] = React.useState<QueryExecuteResponse | null>(null);

  const [selectedIds, setSelectedIds] = React.useState<Set<number>>(new Set());
  const [narrative, setNarrative] = React.useState("");

  const evidenceBandFromRecord = React.useCallback((r: RecordSummary) => {
    const rs = (r.reviewStatus || "").toLowerCase();
    if (r.directness !== "direct") return "Low" as const;
    if (rs === "human_checked" || rs === "corrected") return "High" as const;
    if (rs === "auto_ingested" || rs === "unreviewed") return "Medium" as const;
    if (rs === "disputed") return "Low" as const;
    return "Low" as const;
  }, []);

  const onRun = async () => {
    setError(null);
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", String(limit));
      if (recordType !== "all") params.set("recordType", recordType);
      if (reviewStatus !== "all") params.set("reviewStatus", reviewStatus);
      if (directness !== "all") params.set("directness", directness);
      if (amountMin && parseInt(amountMin, 10)) params.set("amountMin", amountMin);
      if (amountMax && parseInt(amountMax, 10)) params.set("amountMax", amountMax);
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);
      if (sector) params.set("sector", sector);

      const res = await fetch(`/api/query/execute?${params.toString()}`);
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));

      const json = (await res.json()) as QueryExecuteResponse;

      const filtered =
        entityFocus === "all"
          ? json.records
          : json.records.filter((r) => (r.entityType ?? "").toLowerCase() === entityFocus.toLowerCase());

      setData({ ...json, records: filtered });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown error");
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  const onAddToNarrative = () => {
    if (!data) return;
    const chosen = data.records.filter((r) => selectedIds.has(r.id));
    if (!chosen.length) return;

    const bullets = chosen
      .map((r) => {
        const band = evidenceBandFromRecord(r);
        const date = r.date ? formatDate(r.date) : "date unknown";
        const amount = r.amount ? ` · ${r.amount}` : "";
        return `- ${formatRecordTypeLabel(r.recordType)}: ${r.title} (${date}, Evidence: ${band})${amount}`;
      })
      .join("\n");

    setNarrative((prev) => (prev ? `${prev}\n\n${bullets}` : bullets));
  };

  const toggleSelected = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <Container className="pb-24">
      <div className="py-10">
        <h1 className="text-4xl font-serif font-bold text-foreground">Query Builder</h1>
        <p className="mt-3 text-sm text-muted-foreground max-w-3xl">
          Compose record filters (v1) and build a descriptive narrative from selected results.
        </p>
      </div>

      <Card className="p-5 mb-10">
        <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
          <div className="md:col-span-2">
            <label htmlFor="qb-field-1" className="text-xs text-muted-foreground">Entity focus (client-side)</label>
            <select
              id="qb-field-1"
              value={entityFocus}
              onChange={(e) => setEntityFocus(e.target.value as EntityType)}
              className="mt-1 w-full rounded-xl border border-border/50 bg-background px-3 py-2 text-sm"
            >
              <option value="all">All</option>
              <option value="person">Person</option>
              <option value="organisation">Organisation</option>
              <option value="appg">APPG</option>
            </select>
          </div>
          <div>
            <label htmlFor="qb-field-2" className="text-xs text-muted-foreground">Record type</label>
            <select
              id="qb-field-2"
              value={recordType}
              onChange={(e) => setRecordType(e.target.value)}
              className="mt-1 w-full rounded-xl border border-border/50 bg-background px-3 py-2 text-sm"
            >
              <option value="all">All</option>
              <option value="donation">Donations</option>
              <option value="interest">Interests</option>
              <option value="travel">Travel</option>
              <option value="appg_officer">APPG officers</option>
              <option value="appg_support">APPG support</option>
              <option value="contract">Public contracts</option>
              <option value="business_appointment">Business appointment advice</option>
              <option value="meeting">Ministerial meetings</option>
            </select>
          </div>
          <div>
            <label htmlFor="qb-field-3" className="text-xs text-muted-foreground">Review status</label>
            <select
              id="qb-field-3"
              value={reviewStatus}
              onChange={(e) => setReviewStatus(e.target.value)}
              className="mt-1 w-full rounded-xl border border-border/50 bg-background px-3 py-2 text-sm"
            >
              <option value="all">All</option>
              <option value="auto_ingested">From official register — not individually reviewed</option>
              <option value="human_checked">Reviewed by a person</option>
              <option value="corrected">Corrected</option>
            </select>
          </div>
          <div>
            <label htmlFor="qb-field-4" className="text-xs text-muted-foreground">Directness</label>
            <select
              id="qb-field-4"
              value={directness}
              onChange={(e) => setDirectness(e.target.value)}
              className="mt-1 w-full rounded-xl border border-border/50 bg-background px-3 py-2 text-sm"
            >
              <option value="all">All</option>
              <option value="direct">direct</option>
              <option value="inferred">inferred</option>
            </select>
          </div>
          <div>
            <label htmlFor="qb-field-5" className="text-xs text-muted-foreground">Limit</label>
            <input
              id="qb-field-5"
              type="number"
              value={limit}
              onChange={(e) => setLimit(Math.max(1, parseInt(e.target.value || "20", 10)))}
              className="mt-1 w-full rounded-xl border border-border/50 bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="md:col-span-1">
            <label htmlFor="qb-field-6" className="text-xs text-muted-foreground">Page</label>
            <input
              id="qb-field-6"
              type="number"
              value={page}
              onChange={(e) => setPage(Math.max(1, parseInt(e.target.value || "1", 10)))}
              className="mt-1 w-full rounded-xl border border-border/50 bg-background px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="qb-field-7" className="text-xs text-muted-foreground">Amount min (£)</label>
            <input
              id="qb-field-7"
              type="number"
              min={0}
              value={amountMin}
              onChange={(e) => setAmountMin(e.target.value)}
              placeholder="e.g. 10000"
              className="mt-1 w-full rounded-xl border border-border/50 bg-background px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="qb-field-8" className="text-xs text-muted-foreground">Amount max (£)</label>
            <input
              id="qb-field-8"
              type="number"
              min={0}
              value={amountMax}
              onChange={(e) => setAmountMax(e.target.value)}
              placeholder="e.g. 100000"
              className="mt-1 w-full rounded-xl border border-border/50 bg-background px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="qb-field-9" className="text-xs text-muted-foreground">Date from</label>
            <input
              id="qb-field-9"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="mt-1 w-full rounded-xl border border-border/50 bg-background px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="qb-field-10" className="text-xs text-muted-foreground">Date to</label>
            <input
              id="qb-field-10"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="mt-1 w-full rounded-xl border border-border/50 bg-background px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="qb-field-11" className="text-xs text-muted-foreground">Sector</label>
            <select
              id="qb-field-11"
              value={sector}
              onChange={(e) => setSector(e.target.value)}
              className="mt-1 w-full rounded-xl border border-border/50 bg-background px-3 py-2 text-sm"
            >
              <option value="">All</option>
              <option value="Energy">Energy</option>
              <option value="Finance">Finance</option>
              <option value="Defence">Defence</option>
              <option value="Property">Property</option>
              <option value="Healthcare">Healthcare</option>
              <option value="Technology">Technology</option>
              <option value="Media">Media</option>
              <option value="Other">Other</option>
            </select>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between gap-3">
          {error ? (
            <div className="text-sm text-red-900 flex items-center gap-2">
              <AlertCircle className="w-4 h-4" />
              {error}
            </div>
          ) : (
            <div className="text-xs text-muted-foreground">Filters are applied server-side (v1).</div>
          )}
          <button
            onClick={onRun}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-70"
            disabled={loading}
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            Run query
          </button>
        </div>
      </Card>

      {!loading && !data && !error && (
        <EmptyState
          title="Build a query"
          description="Select filters and click Run. Add matching records to your narrative."
        />
      )}

      {data && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2">
            <Card className="p-5 mb-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-foreground">Results</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    Showing page {data.page} · {data.records.length} results (of {data.total}).
                    {(() => {
                      const { totalDonationAmount, totalInterestAmount, totalTravelAmount, totalFinancialAmount } = data.records.reduce(
                        (acc, r) => {
                          const amt = r.amount ? parseFloat(String(r.amount).replace(/[^0-9.-]+/g, "")) : 0;
                          if (!Number.isFinite(amt)) return acc;
                          if (r.recordType === "donation") acc.totalDonationAmount += amt;
                          else if (r.recordType === "interest") acc.totalInterestAmount += amt;
                          else if (r.recordType === "travel") acc.totalTravelAmount += amt;
                          acc.totalFinancialAmount += amt;
                          return acc;
                        },
                        { totalDonationAmount: 0, totalInterestAmount: 0, totalTravelAmount: 0, totalFinancialAmount: 0 }
                      );
                      return (totalDonationAmount > 0 || totalInterestAmount > 0 || totalTravelAmount > 0) ? (
                        <span className="block mt-1 font-medium text-foreground">
                          Donations: {formatMoney(totalDonationAmount.toFixed(2))}
                          {" · "}
                          Interests: {formatMoney(totalInterestAmount.toFixed(2))}
                          {" · "}
                          Travel: {formatMoney(totalTravelAmount.toFixed(2))}
                          {totalFinancialAmount > 0 && <> · Total: {formatMoney(totalFinancialAmount.toFixed(2))}</>}
                        </span>
                      ) : null;
                    })()}
                  </div>
                </div>
                <Badge variant="neutral">v1</Badge>
              </div>

              {!data.records.length ? (
                <div className="mt-4 text-sm text-muted-foreground">No records matched.</div>
              ) : (
                <div className="mt-4 space-y-3">
                  {data.records.map((r) => {
                    const selected = selectedIds.has(r.id);
                    const band = evidenceBandFromRecord(r);
                    return (
                      <div
                        key={r.id}
                        className={`rounded-lg border border-border/50 p-3 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 ${
                          selected ? "bg-slate-50" : "bg-white"
                        }`}
                      >
                        <div className="min-w-0">
                          <label className="inline-flex items-start gap-3 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={selected}
                              onChange={() => toggleSelected(r.id)}
                              className="mt-1"
                            />
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-foreground">{r.title}</div>
                              <div className="mt-1 text-xs text-muted-foreground">
                                {formatRecordTypeLabel(r.recordType)} · {r.directness} · {formatDate(r.date)}
                              </div>
                              {r.amount && <div className="mt-2 text-sm font-semibold text-emerald-700">{formatMoney(r.amount)}</div>}
                              <div className="mt-2 flex flex-wrap gap-2 items-center">
                                <ReviewStatusBadge status={r.reviewStatus} />
                                <Badge variant={band === "High" ? "success" : band === "Medium" ? "warning" : "neutral"}>
                                  Evidence: {band}
                                </Badge>
                              </div>
                              {r.sourceName ? (
                                <div className="mt-2 text-xs text-muted-foreground">
                                  Source:{" "}
                                  <Link href={`/sources/${r.sourceId ?? ""}`} className="text-primary hover:underline font-medium">
                                    {r.sourceName}
                                  </Link>
                                </div>
                              ) : null}
                            </div>
                          </label>
                        </div>
                        <div className="shrink-0">
                          <Link
                            href={getRecordRoute(r.id)}
                            className="text-xs px-3 py-1 rounded-full border border-border/50 hover:bg-slate-50 bg-background inline-flex items-center"
                          >
                            View record
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>

          <div>
            <Card className="p-5 mb-4">
              <div className="text-sm font-semibold text-foreground">Narrative builder (local)</div>
              <div className="mt-1 text-xs text-muted-foreground">Persist later (v1, no backend).</div>

              <button
                onClick={onAddToNarrative}
                className="mt-4 w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-70"
                disabled={selectedIds.size === 0}
              >
                Add selected to narrative ({selectedIds.size})
              </button>

              <textarea
                value={narrative}
                onChange={(e) => setNarrative(e.target.value)}
                className="mt-4 w-full min-h-[240px] rounded-xl border border-border/50 bg-background px-3 py-2 text-sm"
                placeholder="Write a descriptive narrative here..."
              />
            </Card>

            <Card className="p-5">
              <div className="text-sm font-semibold text-foreground">Export narrative (v1)</div>
              <div className="mt-1 text-xs text-muted-foreground">Copy JSON to clipboard.</div>
              <button
                onClick={() => {
                  const payload = { leftToNarrative: true, narrative };
                  navigator.clipboard?.writeText(JSON.stringify(payload, null, 2));
                }}
                className="mt-4 w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-border/50 hover:bg-slate-50 bg-background"
                disabled={!narrative.trim()}
              >
                Copy JSON
              </button>
            </Card>
          </div>
        </div>
      )}
    </Container>
  );
}

