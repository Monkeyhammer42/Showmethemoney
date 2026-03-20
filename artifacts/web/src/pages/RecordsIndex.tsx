import React from "react";
import { useSearch, useLocation } from "wouter";
import { Container, PageIntro, Card, ReviewStatusBadge, EmptyState } from "@/components/shared";
import { useGetRecords } from "@workspace/api-client-react";
import { formatRecordTypeLabel, formatDate, formatDirectnessLabel, formatMoney } from "@/lib/format";
import { getRecordRoute, getEntityRouteFromParts } from "@/lib/routes";
import { Link } from "wouter";
import { Loader2, Filter, AlertCircle, ChevronLeft, ChevronRight } from "lucide-react";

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
  const page = parseInt(searchParams.get("page") || "1", 10);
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

  return (
    <Container className="py-12 min-w-0">
      <PageIntro 
        title="Public Records" 
        description="Browse the canonical dataset of political influence. All data is sourced directly from verifiable public registers." 
      />

      <div className="flex flex-col lg:flex-row gap-8 items-start">
        {/* Sidebar Filters */}
        <div className="w-full lg:w-64 shrink-0 space-y-6 sticky top-24">
          <div className="flex items-center gap-2 pb-4 border-b border-border">
            <Filter className="w-5 h-5 text-muted-foreground" />
            <h3 className="font-semibold text-lg">Filters</h3>
          </div>

          <div className="space-y-3">
            <label className="text-sm font-medium text-foreground block">Record Type</label>
            <select 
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
            </select>
          </div>

          <div className="space-y-3">
            <label className="text-sm font-medium text-foreground block">Review Status</label>
            <select 
              className="w-full bg-white border border-border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
              value={reviewStatus || ""}
              onChange={(e) => handleFilterChange("reviewStatus", e.target.value)}
            >
              <option value="">All Statuses</option>
              <option value="human_checked">Human Checked</option>
              <option value="auto_ingested">Auto-Ingested</option>
              <option value="unreviewed">Unreviewed</option>
              <option value="disputed">Disputed</option>
              <option value="corrected">Corrected</option>
            </select>
          </div>

          <div className="space-y-3">
            <label className="text-sm font-medium text-foreground block">Amount min (£)</label>
            <input
              type="number"
              min={0}
              className="w-full bg-white border border-border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
              placeholder="e.g. 10000"
              value={amountMin ?? ""}
              onChange={(e) => handleFilterChange("amountMin", e.target.value)}
            />
          </div>

          <div className="space-y-3">
            <label className="text-sm font-medium text-foreground block">Amount max (£)</label>
            <input
              type="number"
              min={0}
              className="w-full bg-white border border-border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
              placeholder="e.g. 100000"
              value={amountMax ?? ""}
              onChange={(e) => handleFilterChange("amountMax", e.target.value)}
            />
          </div>

          <div className="space-y-3">
            <label className="text-sm font-medium text-foreground block">Date from</label>
            <input
              type="date"
              className="w-full bg-white border border-border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
              value={dateFrom ?? ""}
              onChange={(e) => handleFilterChange("dateFrom", e.target.value)}
            />
          </div>

          <div className="space-y-3">
            <label className="text-sm font-medium text-foreground block">Date to</label>
            <input
              type="date"
              className="w-full bg-white border border-border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
              value={dateTo ?? ""}
              onChange={(e) => handleFilterChange("dateTo", e.target.value)}
            />
          </div>

          <div className="space-y-3">
            <label className="text-sm font-medium text-foreground block">Organisation sector</label>
            <select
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
            <label className="text-sm font-medium text-foreground block">Link Type (Directness)</label>
            <select 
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
              description="There was an error communicating with the database. Please try refreshing the page." 
            />
          )}

          {data && data.records.length === 0 && (
            <EmptyState 
              title="No records found" 
              description="No records match your selected filters. Try broadening your criteria." 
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
                      Showing {data.records.length} records (Page {data.page})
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
              
              {data.records.map((record) => (
                <Card key={record.id} className="p-5 hover:border-primary/30 transition-colors shadow-sm hover:shadow-md">
                  <div className="flex flex-col md:flex-row gap-4 justify-between md:items-start">
                    <div>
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
                    
                    <div className="md:text-right shrink-0">
                      {record.amount && (
                        <div className="text-xl font-bold text-emerald-700 mb-1">{formatMoney(record.amount)}</div>
                      )}
                      <div className="text-sm text-muted-foreground">{formatDate(record.date)}</div>
                    </div>
                  </div>
                </Card>
              ))}

              {/* Pagination (Simple next/prev) */}
              <div className="flex items-center justify-between pt-8 border-t border-border mt-8">
                <button 
                  disabled={page <= 1}
                  onClick={() => handlePageChange(page - 1)}
                  className="flex items-center px-4 py-2 border border-border rounded-lg text-sm font-medium bg-white hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  <ChevronLeft className="w-4 h-4 mr-1" /> Previous
                </button>
                <span className="text-sm font-medium text-muted-foreground">Page {page} of {Math.ceil(data.total / limit) || 1}</span>
                <button 
                  disabled={data.records.length < limit}
                  onClick={() => handlePageChange(page + 1)}
                  className="flex items-center px-4 py-2 border border-border rounded-lg text-sm font-medium bg-white hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  Next <ChevronRight className="w-4 h-4 ml-1" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </Container>
  );
}
