import React from "react";
import { useSearch, useLocation, Link } from "wouter";
import { useGetRecords } from "@workspace/api-client-react";
import { Container, PageIntro, Card, ReviewStatusBadge, EmptyState, Badge } from "@/components/shared";
import { formatRecordTypeLabel, formatDate, formatDirectnessLabel, formatMoney } from "@/lib/format";
import { getRecordRoute, getEntityRouteFromParts } from "@/lib/routes";
import { Loader2, Filter, AlertCircle, Target, Activity, Copy } from "lucide-react";

type JournalistPreset = "none" | "highDonations" | "interestsPlusDonations" | "travelAndGifts";
type EntityFilter = "all" | "person" | "organisation" | "appg";

export default function JournalistMode() {
  const searchString = useSearch();
  const [, setLocation] = useLocation();
  const searchParams = new URLSearchParams(searchString);

  const recordType = searchParams.get("recordType") || undefined;
  const reviewStatus = searchParams.get("reviewStatus") || undefined;
  const directness = searchParams.get("directness") || undefined;
  const amountMin = searchParams.get("amountMin") ? parseInt(searchParams.get("amountMin")!, 10) : undefined;
  const amountMax = searchParams.get("amountMax") ? parseInt(searchParams.get("amountMax")!, 10) : undefined;
  const dateFrom = searchParams.get("dateFrom") || undefined;
  const dateTo = searchParams.get("dateTo") || undefined;
  const sector = searchParams.get("sector") || undefined;
  const page = parseInt(searchParams.get("page") || "1", 10);

  const [preset, setPreset] = React.useState<JournalistPreset>("none");
  const [entityFilter, setEntityFilter] = React.useState<EntityFilter>("all");

  // When recordType is "All" we fetch more results because the API sorts by newest-first across
  // mixed record types. Entity-focus filtering is applied client-side, so APPG records can fall
  // beyond the first small page even though they exist.
  const limit = !recordType && entityFilter === "appg" ? 100 : 30;

  const { data, isLoading, isError } = useGetRecords({
    recordType,
    reviewStatus,
    directness,
    page,
    limit,
  });

  const handleFilterChange = (key: string, value: string) => {
    const params = new URLSearchParams(searchString);
    if (value) {
      params.set(key, value);
    } else {
      params.delete(key);
    }
    params.set("page", "1");
    setLocation(`/journalist?${params.toString()}`);
  };

  const handlePageChange = (newPage: number) => {
    const params = new URLSearchParams(searchString);
    params.set("page", newPage.toString());
    setLocation(`/journalist?${params.toString()}`);
  };

  const filteredRecords = React.useMemo(() => {
    if (!data) return [];
    let records = [...data.records];

    if (entityFilter !== "all") {
      records = records.filter((r) => {
        if (entityFilter === "person") {
          return typeof r.linksPerson === "boolean" ? r.linksPerson : r.entityType === "person";
        }
        if (entityFilter === "organisation") {
          return typeof r.linksOrganisation === "boolean"
            ? r.linksOrganisation
            : r.entityType === "organisation";
        }
        if (entityFilter === "appg") {
          return typeof r.linksAppg === "boolean" ? r.linksAppg : r.entityType === "appg";
        }
        return true;
      });
    }

    if (preset === "highDonations") {
      records = records.filter((r) => {
        if (r.recordType !== "donation" || !r.amount) return false;
        const n = Number(r.amount.replace(/[^\d.]/g, ""));
        return n >= 10000; // 10k+ demo threshold
      });
    } else if (preset === "interestsPlusDonations") {
      records = records.filter((r) => r.recordType === "donation" || r.recordType === "interest");
    } else if (preset === "travelAndGifts") {
      records = records.filter((r) => r.recordType === "travel");
    }

    return records;
  }, [data, entityFilter, preset]);

  return (
    <Container className="py-12">
      <PageIntro
        title="Research workspace"
        description="Filter donations, interests, and travel by amount, sector, date, and more. Save queries, share links. All data from verifiable public records."
      />

      <div className="grid lg:grid-cols-[18rem,minmax(0,1fr)] gap-8 items-start">
        {/* Sticky only on lg+ (side-by-side). On narrow screens sticky covered the list when scrolling. */}
        <div
          className="space-y-8 rounded-xl border border-border bg-card p-4 shadow-sm lg:sticky lg:top-24 lg:self-start lg:z-0 lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto"
        >
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-border">
            <div className="flex items-center gap-2">
              <Filter className="w-5 h-5 text-muted-foreground" />
              <h3 className="font-semibold text-lg">Filters</h3>
            </div>
            <button
              type="button"
              onClick={() => {
                const url = `${window.location.origin}${window.location.pathname}${searchString ? `?${searchString}` : ""}`;
                void navigator.clipboard.writeText(url);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border hover:bg-muted/60 text-xs"
              title="Copy link with current filters"
            >
              <Copy className="w-3.5 h-3.5" /> Share link
            </button>
          </div>

          <div className="space-y-3">
            <label htmlFor="jou-record-type" className="text-sm font-medium text-foreground block">Record type</label>
            <select id="jou-record-type"
              className="w-full bg-white border border-border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
              value={recordType || ""}
              onChange={(e) => handleFilterChange("recordType", e.target.value)}
            >
              <option value="">All</option>
              <option value="donation">Donations</option>
              <option value="interest">Registered interests</option>
              <option value="travel">Sponsored travel</option>
              <option value="appg_officer">APPG officers</option>
              <option value="appg_support">APPG support</option>
              <option value="contract">Public contracts</option>
              <option value="business_appointment">Business appointment advice</option>
              <option value="meeting">Ministerial meetings</option>
            </select>
          </div>

          <div className="space-y-3">
            <label htmlFor="jou-review-status" className="text-sm font-medium text-foreground block">Review status</label>
            <select id="jou-review-status"
              className="w-full bg-white border border-border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
              value={reviewStatus || ""}
              onChange={(e) => handleFilterChange("reviewStatus", e.target.value)}
            >
              <option value="">All statuses</option>
              <option value="auto_ingested">From official register — not individually reviewed</option>
              <option value="human_checked">Reviewed by a person</option>
              <option value="corrected">Corrected</option>
            </select>
          </div>

          <div className="space-y-3">
            <label htmlFor="jou-link-type-directness" className="text-sm font-medium text-foreground block">Link type (directness)</label>
            <select id="jou-link-type-directness"
              className="w-full bg-white border border-border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
              value={directness || ""}
              onChange={(e) => handleFilterChange("directness", e.target.value)}
            >
              <option value="">All links</option>
              <option value="direct">Direct</option>
              <option value="inferred">Inferred</option>
            </select>
          </div>

          <div className="space-y-3">
            <label htmlFor="jou-amount-min" className="text-sm font-medium text-foreground block">Amount min (£)</label>
            <input id="jou-amount-min"
              type="number"
              min={0}
              className="w-full bg-white border border-border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
              placeholder="e.g. 10000"
              value={amountMin ?? ""}
              onChange={(e) => handleFilterChange("amountMin", e.target.value ? String(parseInt(e.target.value, 10) || "") : "")}
            />
          </div>

          <div className="space-y-3">
            <label htmlFor="jou-amount-max" className="text-sm font-medium text-foreground block">Amount max (£)</label>
            <input id="jou-amount-max"
              type="number"
              min={0}
              className="w-full bg-white border border-border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
              placeholder="e.g. 100000"
              value={amountMax ?? ""}
              onChange={(e) => handleFilterChange("amountMax", e.target.value ? String(parseInt(e.target.value, 10) || "") : "")}
            />
          </div>

          <div className="space-y-3">
            <label htmlFor="jou-date-from" className="text-sm font-medium text-foreground block">Date from</label>
            <input id="jou-date-from"
              type="date"
              className="w-full bg-white border border-border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
              value={dateFrom ?? ""}
              onChange={(e) => handleFilterChange("dateFrom", e.target.value || "")}
            />
          </div>

          <div className="space-y-3">
            <label htmlFor="jou-date-to" className="text-sm font-medium text-foreground block">Date to</label>
            <input id="jou-date-to"
              type="date"
              className="w-full bg-white border border-border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
              value={dateTo ?? ""}
              onChange={(e) => handleFilterChange("dateTo", e.target.value || "")}
            />
          </div>

          <div className="space-y-3">
            <label htmlFor="jou-organisation-sector" className="text-sm font-medium text-foreground block">Organisation sector</label>
            <select id="jou-organisation-sector"
              className="w-full bg-white border border-border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
              value={sector || ""}
              onChange={(e) => handleFilterChange("sector", e.target.value)}
            >
              <option value="">All sectors</option>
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

          <div className="space-y-3 pt-4 border-t border-border">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-muted-foreground" />
              <h3 className="font-semibold text-sm">Entity focus</h3>
            </div>
            <p className="text-xs text-muted-foreground">
              Filters by which entity types each record links to (e.g. donations link both an MP and a donor company).
            </p>
            <div className="flex flex-wrap gap-2">
              {(["all", "person", "organisation", "appg"] as EntityFilter[]).map((v) => (
                <button
                  key={v}
                  onClick={() => setEntityFilter(v)}
                  className={
                    "px-2 py-1 rounded-full border text-xs transition-colors " +
                    (entityFilter === v
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background text-foreground border-border")
                  }
                >
                  {v === "all" ? "All entities" : v === "person" ? "People" : v === "organisation" ? "Organisations" : "APPGs"}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3 pt-4 border-t border-border">
            <div className="flex items-center gap-2">
              <Target className="w-4 h-4 text-muted-foreground" />
              <h3 className="font-semibold text-sm">Presets (optional)</h3>
            </div>
            <p className="text-xs text-muted-foreground">
              These are descriptive shortcuts over the filters above. They never label anything as suspicious — they only group records.
            </p>
            <div className="flex flex-col gap-2">
              <button
                onClick={() => setPreset("none")}
                className={
                  "text-left px-3 py-1.5 rounded-lg border text-xs " +
                  (preset === "none"
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background text-foreground border-border")
                }
              >
                No preset – show raw results
              </button>
              <button
                onClick={() => setPreset("highDonations")}
                className={
                  "text-left px-3 py-1.5 rounded-lg border text-xs " +
                  (preset === "highDonations"
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background text-foreground border-border")
                }
              >
                Larger donations (≈£10k+)
              </button>
              <button
                onClick={() => setPreset("interestsPlusDonations")}
                className={
                  "text-left px-3 py-1.5 rounded-lg border text-xs " +
                  (preset === "interestsPlusDonations"
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background text-foreground border-border")
                }
              >
                Donations and registered interests
              </button>
              <button
                onClick={() => setPreset("travelAndGifts")}
                className={
                  "text-left px-3 py-1.5 rounded-lg border text-xs " +
                  (preset === "travelAndGifts"
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background text-foreground border-border")
                }
              >
                Sponsored travel and hospitality
              </button>
            </div>
          </div>
        </div>

        <div className="flex-1 min-w-0">
          {isLoading && (
            <div className="py-16 flex flex-col items-center justify-center text-muted-foreground">
              <Loader2 className="w-8 h-8 animate-spin mb-3 text-primary" />
              <p>Loading records…</p>
            </div>
          )}

          {isError && (
            <EmptyState
              icon={AlertCircle}
              title="Failed to load records"
              description="Something went wrong. Try refreshing."
            />
          )}

          {data && filteredRecords.length === 0 && !isError && !isLoading && (
            <EmptyState
              icon={Filter}
              title="No records match"
              description="Relax filters or try a different preset."
            />
          )}

          {data && filteredRecords.length > 0 && (
            <div className="space-y-4">
              {(() => {
                const { totalDonationAmount, totalInterestAmount, totalTravelAmount, totalFinancialAmount } = filteredRecords.reduce(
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
                return (
                  <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-border">
                    <div className="text-sm text-muted-foreground">
                      Showing {filteredRecords.length} of {data.records.length} records on this page
                      {preset !== "none" && (
                        <span className="ml-1 text-xs text-amber-700">
                          (preset and entity focus applied client-side)
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-4 text-sm">
                      <span className="text-muted-foreground">Page {data.page} · total approx. {data.total}</span>
                      {(totalDonationAmount > 0 || totalInterestAmount > 0 || totalTravelAmount > 0) && (
                        <span className="font-medium text-foreground">
                          Donations: {formatMoney(totalDonationAmount.toFixed(2))}
                          {" · "}
                          Interests: {formatMoney(totalInterestAmount.toFixed(2))}
                          {" · "}
                          Travel: {formatMoney(totalTravelAmount.toFixed(2))}
                          {totalFinancialAmount > 0 && <> · Total: {formatMoney(totalFinancialAmount.toFixed(2))}</>}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })()}

              {filteredRecords.map((record) => (
                <Card
                  key={record.id}
                  className="p-5 hover:border-primary/30 transition-colors shadow-sm hover:shadow-md"
                >
                  <div className="flex flex-col md:flex-row gap-4 justify-between md:items-start">
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap gap-2 mb-2">
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-800 border border-slate-200">
                          {formatRecordTypeLabel(record.recordType)}
                        </span>
                        <ReviewStatusBadge status={record.reviewStatus} />
                        {record.directness === "inferred" && (
                          <Badge variant="warning">Inferred link</Badge>
                        )}
                        {record.entityType && (
                          <Badge variant="neutral" className="uppercase tracking-wide text-[10px]">
                            {record.entityType}
                          </Badge>
                        )}
                      </div>

                      <h3 className="text-lg font-bold text-foreground">
                        <Link href={getRecordRoute(record.id)} className="hover:text-primary hover:underline">
                          {record.title}
                        </Link>
                      </h3>

                      {record.entityName && record.entitySlug && record.entityType && (
                        <div className="mt-2 text-sm text-muted-foreground">
                          Linked to:{" "}
                          <Link
                            href={getEntityRouteFromParts(record.entityType, record.entitySlug)}
                            className="text-primary hover:underline font-medium"
                          >
                            {record.entityName}
                          </Link>
                        </div>
                      )}

                      <div className="mt-3 text-xs text-muted-foreground">
                        Directness: {formatDirectnessLabel(record.directness)} · Source:{" "}
                        {record.sourceName ?? "Unknown"}
                      </div>
                    </div>

                    <div className="md:text-right shrink-0 min-w-[120px]">
                      {record.amount && (
                        <div className="text-xl font-bold text-emerald-700 mb-1">{formatMoney(record.amount)}</div>
                      )}
                      <div className="text-sm text-muted-foreground">{formatDate(record.date)}</div>
                    </div>
                  </div>
                </Card>
              ))}

              <div className="flex items-center justify-between pt-6 border-t border-border mt-6 text-sm">
                <button
                  disabled={page <= 1}
                  onClick={() => handlePageChange(page - 1)}
                  className="px-3 py-1.5 border border-border rounded-lg bg-white hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Previous page
                </button>
                <span className="text-muted-foreground">
                  Page {data.page} of {Math.ceil(data.total / limit) || 1}
                </span>
                <button
                  disabled={data.records.length < limit}
                  onClick={() => handlePageChange(page + 1)}
                  className="px-3 py-1.5 border border-border rounded-lg bg-white hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Next page
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </Container>
  );
}

