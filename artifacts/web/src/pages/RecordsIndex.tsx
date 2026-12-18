import React from "react";
import { useSearch, useLocation } from "wouter";
import { Container, PageIntro, Card, ReviewStatusBadge, EmptyState } from "@/components/shared";
import { useGetRecords } from "@workspace/api-client-react";
import { formatRecordTypeLabel, formatDate, formatDirectnessLabel, formatMoney } from "@/lib/format";
import { getRecordRoute, getEntityRouteFromParts } from "@/lib/routes";
import { Link } from "wouter";
import { Loader2, Filter, AlertCircle, ChevronLeft, ChevronRight, ChevronDown } from "lucide-react";
import { SaveInvestigationButton } from "@/components/SaveInvestigationButton";

type PaginationBarProps = {
  clampedPage: number;
  totalPages: number;
  onPageChange: (p: number) => void;
};

function RecordsPaginationBar({ clampedPage, totalPages, onPageChange }: PaginationBarProps) {
  const jumpInputRef = React.useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between pt-6 border-t border-border">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={clampedPage <= 1}
          onClick={() => onPageChange(clampedPage - 1)}
          className="flex items-center px-4 py-2 border border-border rounded-lg text-sm font-medium bg-white hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          <ChevronLeft className="w-4 h-4 mr-1" /> Previous
        </button>
        <span className="text-sm font-medium text-muted-foreground px-1">
          Page {clampedPage} of {totalPages}
        </span>
        <button
          type="button"
          disabled={clampedPage >= totalPages}
          onClick={() => onPageChange(clampedPage + 1)}
          className="flex items-center px-4 py-2 border border-border rounded-lg text-sm font-medium bg-white hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          Next <ChevronRight className="w-4 h-4 ml-1" />
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Go to</span>
        <input
          ref={jumpInputRef}
          aria-label="Page number"
          type="number"
          min={1}
          max={totalPages}
          defaultValue={clampedPage}
          key={clampedPage}
          className="w-16 rounded-md border border-border bg-white px-2 py-1.5 text-sm"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              const v = parseInt((e.target as HTMLInputElement).value, 10);
              if (Number.isFinite(v)) onPageChange(Math.min(totalPages, Math.max(1, v)));
            }
          }}
        />
        <button
          type="button"
          className="rounded-md border border-border bg-white px-2 py-1.5 text-xs hover:bg-muted/60"
          onClick={() => {
            const v = parseInt(jumpInputRef.current?.value ?? "", 10);
            if (Number.isFinite(v)) onPageChange(Math.min(totalPages, Math.max(1, v)));
          }}
        >
          Jump
        </button>
        <span className="text-muted-foreground hidden sm:inline">·</span>
        {[1, 5, 10, 100].map((n) => (
          <button
            key={n}
            type="button"
            className="rounded-md border border-border bg-white px-2 py-1 text-xs hover:bg-muted/60"
            onClick={() => onPageChange(Math.min(totalPages, Math.max(1, clampedPage + n)))}
          >
            +{n}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function RecordsIndex() {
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
  const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
  const limit = 20;

  const { data, isLoading, isError } = useGetRecords({
    recordType,
    reviewStatus,
    directness,
    amountMin: Number.isFinite(amountMin) ? amountMin : undefined,
    amountMax: Number.isFinite(amountMax) ? amountMax : undefined,
    dateFrom,
    dateTo,
    sector,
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
    params.set("page", "1"); // Reset to page 1 on filter change
    setLocation(`/records?${params.toString()}`);
  };

  const handlePageChange = (newPage: number) => {
    const params = new URLSearchParams(searchString);
    params.set("page", newPage.toString());
    setLocation(`/records?${params.toString()}`);
  };

  const totalPages = data ? Math.max(1, Math.ceil(data.total / limit)) : 1;
  const clampedPage = data ? Math.min(page, totalPages) : page;

  React.useEffect(() => {
    if (!data) return;
    const tp = Math.max(1, Math.ceil(data.total / limit));
    if (page > tp) {
      const params = new URLSearchParams(searchString);
      params.set("page", String(tp));
      setLocation(`/records?${params.toString()}`);
    }
  }, [data, page, limit, searchString, setLocation]);

  const clearAllFilters = () => {
    setLocation("/records");
  };

  const hasActiveFilters =
    !!(recordType || reviewStatus || directness || amountMin != null || amountMax != null || dateFrom || dateTo || sector);

  const [expandedId, setExpandedId] = React.useState<number | null>(null);

  return (
    <Container className="py-12 min-w-0">
      <PageIntro 
        title="Public Records" 
        description="Browse the canonical dataset of political donations, interests and related public records. All data is sourced directly from verifiable public registers." 
      />

      <div className="flex flex-col lg:flex-row gap-8 items-start">
        {/* Sidebar Filters */}
        <div className="w-full lg:w-64 shrink-0 space-y-6 sticky top-24">
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-border">
            <div className="flex items-center gap-2">
              <Filter className="w-5 h-5 text-muted-foreground" />
              <h3 className="font-semibold text-lg">Filters</h3>
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="text-xs font-medium text-primary hover:underline"
              >
                Clear all
              </button>
            )}
          </div>

          <div className="space-y-3">
            <label htmlFor="f-record-type" className="text-sm font-medium text-foreground block">Record Type</label>
            <select id="f-record-type" 
              className="w-full bg-white border border-border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
              value={recordType || ""}
              onChange={(e) => handleFilterChange("recordType", e.target.value)}
            >
              <option value="">All Types</option>
              <option value="donation">Donations</option>
              <option value="interest">Registered Interests</option>
              <option value="travel">Sponsored Travel</option>
              <option value="appg_officer">APPG Officers</option>
              <option value="appg_support">APPG Support</option>
              <option value="contract">Public Contracts</option>
              <option value="business_appointment">Business Appointment Advice</option>
              <option value="meeting">Ministerial Meetings</option>
            </select>
          </div>

          <div className="space-y-3">
            <label htmlFor="f-review-status" className="text-sm font-medium text-foreground block">Review Status</label>
            <select id="f-review-status" 
              className="w-full bg-white border border-border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
              value={reviewStatus || ""}
              onChange={(e) => handleFilterChange("reviewStatus", e.target.value)}
            >
              <option value="">All Statuses</option>
              <option value="auto_ingested">From official register — not individually reviewed</option>
              <option value="human_checked">Reviewed by a person</option>
              <option value="corrected">Corrected</option>
            </select>
          </div>

          <div className="space-y-3">
            <label htmlFor="f-amount-min" className="text-sm font-medium text-foreground block">Amount min (£)</label>
            <input id="f-amount-min"
              type="number"
              min={0}
              className="w-full bg-white border border-border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
              placeholder="e.g. 10000"
              value={amountMin ?? ""}
              onChange={(e) => handleFilterChange("amountMin", e.target.value)}
            />
          </div>

          <div className="space-y-3">
            <label htmlFor="f-amount-max" className="text-sm font-medium text-foreground block">Amount max (£)</label>
            <input id="f-amount-max"
              type="number"
              min={0}
              className="w-full bg-white border border-border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
              placeholder="e.g. 100000"
              value={amountMax ?? ""}
              onChange={(e) => handleFilterChange("amountMax", e.target.value)}
            />
          </div>

          <div className="space-y-3">
            <label htmlFor="f-date-from" className="text-sm font-medium text-foreground block">Date from</label>
            <input id="f-date-from"
              type="date"
              className="w-full bg-white border border-border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
              value={dateFrom ?? ""}
              onChange={(e) => handleFilterChange("dateFrom", e.target.value)}
            />
          </div>

          <div className="space-y-3">
            <label htmlFor="f-date-to" className="text-sm font-medium text-foreground block">Date to</label>
            <input id="f-date-to"
              type="date"
              className="w-full bg-white border border-border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
              value={dateTo ?? ""}
              onChange={(e) => handleFilterChange("dateTo", e.target.value)}
            />
          </div>

          <div className="space-y-3">
            <label htmlFor="f-organisation-sector" className="text-sm font-medium text-foreground block">Organisation sector</label>
            <select id="f-organisation-sector"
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

          <div className="space-y-3">
            <label htmlFor="f-link-type-directness" className="text-sm font-medium text-foreground block">Link Type (Directness)</label>
            <select id="f-link-type-directness" 
              className="w-full bg-white border border-border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
              value={directness || ""}
              onChange={(e) => handleFilterChange("directness", e.target.value)}
            >
              <option value="">All Links</option>
              <option value="direct">Direct</option>
              <option value="inferred">Inferred</option>
            </select>
          </div>
        </div>

        {/* Results List */}
        <div className="flex-1 w-full min-w-0">
          {isLoading && (
            <div className="py-20 flex flex-col items-center justify-center text-muted-foreground">
              <Loader2 className="w-10 h-10 animate-spin mb-4 text-primary" />
              <p>Loading records...</p>
            </div>
          )}

          {isError && (
            <EmptyState 
              icon={AlertCircle}
              title="Failed to load records" 
              description="Something went wrong. Try refreshing." 
            />
          )}

          {data && data.records.length === 0 && (
            <EmptyState 
              icon={Filter}
              title="No records match" 
              description={
                sector
                  ? "No rows with an organisation in this sector and your other filters. Try “All sectors”, or note that person-only records have no organisation sector."
                  : "Try relaxing or clearing filters."
              }
            />
          )}

          {data && data.records.length > 0 && (
            <div className="space-y-4">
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
                return (
                  <div className="flex flex-wrap items-center gap-4 pb-4 border-b border-border">
                    <span className="text-sm text-muted-foreground">
                      Showing {data.records.length} of {data.total} records (page {clampedPage} of {totalPages})
                    </span>
                    <span className="text-sm font-medium text-foreground">
                      Donations: {formatMoney(totalDonationAmount.toFixed(2))}
                      {" · "}
                      Interests: {formatMoney(totalInterestAmount.toFixed(2))}
                      {" · "}
                      Travel: {formatMoney(totalTravelAmount.toFixed(2))}
                      {totalFinancialAmount > 0 && (
                        <> · Total: {formatMoney(totalFinancialAmount.toFixed(2))}</>
                      )}
                    </span>
                  </div>
                );
              })()}

              <RecordsPaginationBar clampedPage={clampedPage} totalPages={totalPages} onPageChange={handlePageChange} />
              
              {data.records.map((record) => {
                const expanded = expandedId === record.id;
                return (
                <Card key={record.id} className="p-5 hover:border-primary/30 transition-colors shadow-sm hover:shadow-md">
                  <div className="flex flex-col md:flex-row gap-4 justify-between md:items-start">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap gap-2 mb-2">
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-800 border border-slate-200">
                          {formatRecordTypeLabel(record.recordType)}
                        </span>
                        <ReviewStatusBadge status={record.reviewStatus} />
                        {record.directness === 'inferred' && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-amber-100 text-amber-800 border border-amber-200">
                            Inferred Link
                          </span>
                        )}
                      </div>
                      
                      <h3 className="text-lg font-bold text-foreground">
                        <Link href={getRecordRoute(record.id)} className="hover:text-primary hover:underline">
                          {record.title}
                        </Link>
                      </h3>
                      
                      {record.entityName && (
                        <div className="mt-2 text-sm text-muted-foreground">
                          Linked to: <Link href={getEntityRouteFromParts(record.entityType, record.entitySlug)} className="text-primary hover:underline font-medium">{record.entityName}</Link>
                        </div>
                      )}
                    </div>
                    
                    <div className="flex flex-col items-end gap-2 shrink-0">
                      {record.amount && (
                        <div className="text-xl font-bold text-emerald-700">{formatMoney(record.amount)}</div>
                      )}
                      <div className="text-sm text-muted-foreground">{formatDate(record.date)}</div>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <SaveInvestigationButton
                          type="record"
                          defaultName={record.title}
                          payload={{ recordId: record.id, title: record.title }}
                          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-sm text-muted-foreground hover:text-primary hover:bg-primary/5 border border-transparent hover:border-primary/20"
                        />
                        <button
                          type="button"
                          onClick={() => setExpandedId((id) => (id === record.id ? null : record.id))}
                          className="inline-flex items-center gap-1 min-h-[24px] px-1 py-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                          aria-expanded={expanded}
                        >
                          Details
                          <ChevronDown className={`w-4 h-4 transition-transform ${expanded ? "rotate-180" : ""}`} />
                        </button>
                      </div>
                    </div>
                  </div>
                  {expanded && (
                    <div className="mt-4 pt-4 border-t border-border text-sm text-muted-foreground space-y-1">
                      <div>
                        <span className="font-medium text-foreground">Directness:</span>{" "}
                        {formatDirectnessLabel(record.directness)}
                      </div>
                      {record.sourceName != null && (
                        <div>
                          <span className="font-medium text-foreground">Source:</span> {record.sourceName}
                          {record.sourceId != null && ` (id ${record.sourceId})`}
                        </div>
                      )}
                      <div className="text-xs">
                        Links: Person {record.linksPerson ? "yes" : "no"} · Organisation {record.linksOrganisation ? "yes" : "no"} · APPG{" "}
                        {record.linksAppg ? "yes" : "no"}
                      </div>
                    </div>
                  )}
                </Card>
                );
              })}

              <RecordsPaginationBar clampedPage={clampedPage} totalPages={totalPages} onPageChange={handlePageChange} />
            </div>
          )}
        </div>
      </div>
    </Container>
  );
}
