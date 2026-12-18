import React, { useState } from "react";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { Card, Badge, EmptyState } from "@/components/shared";
import { Link } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, ClipboardList, AlertCircle, Check, AlertTriangle, Pencil, ChevronLeft, ChevronRight, Zap } from "lucide-react";
import { formatDate, formatRecordTypeLabel, formatMoney } from "@/lib/format";
import { getRecordRoute, getAdminRecordEditRoute, getEntityRouteFromParts, getSourceRoute } from "@/lib/routes";
import { adminFetch } from "@/lib/adminFetch";

const baseUrl = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

type ReviewQueueRecord = {
  id: number;
  title: string;
  recordType: string;
  date: string | null;
  amount: string | null;
  reviewStatus: string;
  reviewNote: string | null;
  evidenceBand?: "High" | "Medium" | "Low";
  sourceId: number;
  sourceName: string;
  entityName: string | null;
  entitySlug: string | null;
  entityType: string | null;
  updatedAt: string;
};

type ReviewQueueResponse = {
  records: ReviewQueueRecord[];
  total: number;
  page: number;
  limit: number;
};

type WatchlistDriftResponse = {
  entries: Array<{
    watchlistId: number;
    watchlistName: string;
    sourceType: string;
    isActive: boolean;
    lastCheckedAt: string | null;
    lastRunAt: string | null;
    daysStale: number | null;
    lastRecordsCreated: number | null;
    lastRunStatus: string | null;
  }>;
};

type SourceCoverageResponse = {
  rows: Array<{ sourceType: string; recordType: string; recordCount: number }>;
};

type PossibleDuplicatesResponse = {
  duplicates: Array<{
    recordType: string;
    title: string;
    amount: string | null;
    sourceId: number;
    ecRef: string | null;
    count: number;
    exampleRecordIds: number[];
  }>;
};

async function fetchReviewQueue(page: number, limit: number): Promise<ReviewQueueResponse> {
  const res = await adminFetch(`${baseUrl}/api/admin/records/review-queue?page=${page}&limit=${limit}`);
  if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
  return res.json();
}

async function updateReviewStatus(
  recordId: number,
  body: { status: string; note?: string | null }
): Promise<void> {
  const res = await adminFetch(`${baseUrl}/api/admin/records/${recordId}/review-status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || "Update failed");
  }
}

async function bulkApprove(opts: { sourceType?: string; recordType?: string; limit?: number }): Promise<{ updated: number }> {
  const res = await adminFetch(`${baseUrl}/api/admin/records/bulk-approve`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(opts),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || "Bulk approve failed");
  }
  return res.json();
}

const SOURCE_TYPES = [
  { value: "", label: "All sources" },
  { value: "electoral_commission", label: "Electoral Commission" },
  { value: "appg_register", label: "APPG Register" },
  { value: "register_of_interests", label: "Register of Interests" },
  { value: "companies_house", label: "Companies House" },
  { value: "parliamentary_record", label: "Parliamentary Record" },
  { value: "lobbying_register", label: "Lobbying Register" },
  { value: "manual_entry", label: "Manual Entry" },
  { value: "other", label: "Other" },
];

export default function AdminReviewQueue() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [disputeRecordId, setDisputeRecordId] = useState<number | null>(null);
  const [disputeNote, setDisputeNote] = useState("");
  const limit = 20;

  const { data, isLoading, isError } = useQuery({
    queryKey: ["admin", "review-queue", page, limit],
    queryFn: () => fetchReviewQueue(page, limit),
  });

  const { data: driftData } = useQuery({
    queryKey: ["admin", "watchlist-drift"],
    queryFn: async () => {
      const res = await fetch(`${baseUrl}/api/analytics/watchlist-drift?limit=6`);
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return res.json() as Promise<WatchlistDriftResponse>;
    },
    staleTime: 5 * 60 * 1000,
  });

  const { data: coverageData } = useQuery({
    queryKey: ["admin", "source-coverage"],
    queryFn: async () => {
      const res = await fetch(`${baseUrl}/api/analytics/source-coverage`);
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return res.json() as Promise<SourceCoverageResponse>;
    },
    staleTime: 10 * 60 * 1000,
  });

  const { data: dupData } = useQuery({
    queryKey: ["admin", "possible-duplicates"],
    queryFn: async () => {
      const res = await fetch(`${baseUrl}/api/analytics/possible-duplicates?limit=8`);
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return res.json() as Promise<PossibleDuplicatesResponse>;
    },
    staleTime: 10 * 60 * 1000,
  });

  const updateStatus = useMutation({
    mutationFn: ({ recordId, status, note }: { recordId: number; status: string; note?: string | null }) =>
      updateReviewStatus(recordId, { status, note }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "review-queue"] });
      setDisputeRecordId(null);
      setDisputeNote("");
    },
  });

  const bulkApprovePage = useMutation({
    mutationFn: async (recordIds: number[]) => {
      for (const id of recordIds) {
        await updateReviewStatus(id, { status: "human_checked" });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "review-queue"] });
    },
  });

  const [bulkSourceType, setBulkSourceType] = useState("");
  const [bulkLimit, setBulkLimit] = useState("");
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const bulkApproveAll = useMutation({
    mutationFn: (opts: { sourceType?: string; limit?: number }) =>
      bulkApprove({
        ...(opts.sourceType && { sourceType: opts.sourceType }),
        ...(opts.limit && opts.limit > 0 && { limit: opts.limit }),
      }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["admin", "review-queue"] });
      setBulkConfirmOpen(false);
      setBulkError(null);
      alert(`Published ${result.updated.toLocaleString()} records (labelled as official-register data, not reviewed).`);
    },
    onError: (err) => {
      setBulkError(err instanceof Error ? err.message : String(err));
    },
  });

  return (
    <AdminLayout>
      <div className="flex items-center gap-2 mb-6">
        <ClipboardList className="w-6 h-6 text-primary" />
        <h2 className="text-2xl font-serif font-bold text-foreground">Review queue</h2>
      </div>

      {data && data.total > 0 && (
        <Card className="p-4 mb-6 border-emerald-200 bg-emerald-50/50">
          <div className="flex items-center gap-2 mb-3">
            <Zap className="w-5 h-5 text-emerald-600" />
            <h3 className="font-semibold text-foreground">Publish as official-register data</h3>
          </div>
          <p className="text-sm text-muted-foreground mb-3">
            Publishes <strong>unreviewed</strong> rows labelled “From official register — not individually reviewed”.
            It does <strong>not</strong> mark anything as reviewed by a person. Official-register imports are already published this way.
            Large batches may take several minutes; if the request times out, use the CLI:{" "}
            <code className="text-xs bg-slate-100 px-1 rounded">pnpm --filter @workspace/scripts run bulk-approve</code>
          </p>
          {bulkError && (
            <div className="mb-3 p-2 rounded bg-red-50 text-red-800 text-sm">{bulkError}</div>
          )}
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Source type</label>
              <select
                value={bulkSourceType}
                onChange={(e) => setBulkSourceType(e.target.value)}
                className="px-3 py-2 border border-border rounded-lg text-sm bg-background min-w-[180px]"
              >
                {SOURCE_TYPES.map((o) => (
                  <option key={o.value || "all"} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Limit (optional)</label>
              <input
                type="number"
                value={bulkLimit}
                onChange={(e) => setBulkLimit(e.target.value)}
                placeholder="No limit"
                min={1}
                className="px-3 py-2 border border-border rounded-lg text-sm bg-background w-32"
              />
            </div>
            <button
              type="button"
              onClick={() => { setBulkError(null); setBulkConfirmOpen(true); }}
              disabled={bulkApproveAll.isPending}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-50"
            >
              {bulkApproveAll.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
              Publish
            </button>
          </div>
        </Card>
      )}

      {bulkConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/30" onClick={() => !bulkApproveAll.isPending && setBulkConfirmOpen(false)} aria-hidden />
          <div className="relative bg-white rounded-xl shadow-xl max-w-md w-full p-6">
            <h3 className="text-lg font-semibold mb-2">Confirm publish</h3>
            <p className="text-sm text-muted-foreground mb-4">
              This will publish all unreviewed records
              {bulkSourceType ? ` from ${SOURCE_TYPES.find((t) => t.value === bulkSourceType)?.label ?? bulkSourceType}` : ""}
              {bulkLimit && parseInt(bulkLimit, 10) > 0 ? ` (up to ${parseInt(bulkLimit, 10).toLocaleString()})` : ""}.
              They will appear on the public site labelled “From official register — not individually reviewed”. Large batches may take several minutes.
            </p>
            {bulkError && (
              <div className="mb-4 p-2 rounded bg-red-50 text-red-800 text-sm">{bulkError}</div>
            )}
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setBulkConfirmOpen(false)}
                disabled={bulkApproveAll.isPending}
                className="px-4 py-2 rounded-lg border border-border text-sm font-medium hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  bulkApproveAll.mutate({
                    sourceType: bulkSourceType || undefined,
                    limit: bulkLimit ? parseInt(bulkLimit, 10) : undefined,
                  });
                }}
                disabled={bulkApproveAll.isPending}
                className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-50"
              >
                {bulkApproveAll.isPending ? "Publishing…" : "Publish"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-8">
        <Card className="p-4">
          <div className="text-sm font-semibold text-foreground">Watchlist drift (v1)</div>
          <div className="mt-2 text-xs text-muted-foreground">Stale sources with no recent ingestion runs.</div>
          <div className="mt-3 space-y-2">
            {driftData?.entries?.length ? (
              driftData.entries.slice(0, 4).map((e) => (
                <div key={e.watchlistId} className="text-xs">
                  <div className="font-medium text-foreground">{e.watchlistName}</div>
                  <div className="text-muted-foreground mt-1">
                    Stale: {e.daysStale ?? "?"}d · Last records: {e.lastRecordsCreated ?? "?"}
                  </div>
                </div>
              ))
            ) : (
              <div className="text-sm text-muted-foreground italic">—</div>
            )}
          </div>
        </Card>

        <Card className="p-4">
          <div className="text-sm font-semibold text-foreground">Source coverage (v1)</div>
          <div className="mt-2 text-xs text-muted-foreground">How many records are linked per source type.</div>
          <div className="mt-3 space-y-2">
            {coverageData?.rows?.length ? (
              coverageData.rows.slice(0, 6).map((r, idx) => (
                <div key={`${r.sourceType}-${r.recordType}-${idx}`} className="text-xs flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">{r.sourceType}</span>
                  <span className="font-medium text-foreground">{formatRecordTypeLabel(r.recordType)}</span>
                  <span className="text-muted-foreground">{r.recordCount}</span>
                </div>
              ))
            ) : (
              <div className="text-sm text-muted-foreground italic">—</div>
            )}
          </div>
        </Card>

        <Card className="p-4">
          <div className="text-sm font-semibold text-foreground">Possible duplicates (v1)</div>
          <div className="mt-2 text-xs text-muted-foreground">Exact-match on title/amount/source and EC ref (when present).</div>
          <div className="mt-3 space-y-2">
            {dupData?.duplicates?.length ? (
              dupData.duplicates.slice(0, 4).map((d) => (
                <div key={`${d.recordType}-${d.title}-${d.sourceId}-${d.ecRef ?? "null"}`} className="text-xs">
                  <div className="font-medium text-foreground">{formatRecordTypeLabel(d.recordType)} · x{d.count}</div>
                  <div className="text-muted-foreground mt-1 truncate">{d.title}</div>
                  {d.ecRef ? <div className="text-[10px] font-mono mt-0.5">EC {d.ecRef}</div> : null}
                </div>
              ))
            ) : (
              <div className="text-sm text-muted-foreground italic">—</div>
            )}
          </div>
        </Card>
      </div>

      {isLoading && (
        <div className="py-12 flex flex-col items-center justify-center text-muted-foreground">
          <Loader2 className="w-10 h-10 animate-spin mb-4" />
          <p>Loading queue...</p>
        </div>
      )}

      {isError && (
        <EmptyState
          icon={AlertCircle}
          title="Failed to load review queue"
          description="Check the API is running and try again."
        />
      )}

      {data && data.records.length === 0 && (
        <EmptyState
          icon={ClipboardList}
          title="Queue empty"
          description="No unreviewed or auto-ingested records. New imports will appear here."
        />
      )}

      {data && data.records.length > 0 && (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4">
              <span className="text-sm text-muted-foreground">
                {data.total} record{data.total !== 1 ? "s" : ""} to review
              </span>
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
                  <span className="text-sm font-medium text-foreground">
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
            <button
              type="button"
              onClick={() => bulkApprovePage.mutate(data.records.map((r) => r.id))}
              disabled={bulkApprovePage.isPending}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-50"
            >
              {bulkApprovePage.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              I have checked these — mark page as reviewed
            </button>
          </div>
          <div className="space-y-4">
            {data.records.map((record) => (
              <Card key={record.id} className="p-4">
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <Link
                        href={getRecordRoute(record.id)}
                        className="font-medium text-foreground hover:text-primary hover:underline"
                      >
                        {record.title}
                      </Link>
                      <div className="flex flex-wrap gap-2 mt-1">
                        <Badge variant="outline">{formatRecordTypeLabel(record.recordType)}</Badge>
                        <Badge variant="neutral">{record.reviewStatus}</Badge>
                        {record.evidenceBand && (
                          <Badge variant={record.evidenceBand === "High" ? "success" : record.evidenceBand === "Medium" ? "warning" : "neutral"}>
                            Evidence: {record.evidenceBand}
                          </Badge>
                        )}
                        {record.amount && (
                          <span className="text-sm font-semibold text-emerald-700">{formatMoney(record.amount)}</span>
                        )}
                      </div>
                      <div className="text-sm text-muted-foreground mt-1">
                        {formatDate(record.date)}
                        {record.entityName && (
                          <>
                            {" · "}
                            <Link
                              href={getEntityRouteFromParts(record.entityType, record.entitySlug)}
                              className="text-primary hover:underline"
                            >
                              {record.entityName}
                            </Link>
                          </>
                        )}
                        {" · "}
                        <Link href={getSourceRoute(record.sourceId)} className="text-primary hover:underline">
                          {record.sourceName}
                        </Link>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateStatus.mutate({ recordId: record.id, status: "human_checked" })}
                        disabled={updateStatus.isPending}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-100 text-emerald-800 text-sm font-medium hover:bg-emerald-200 disabled:opacity-50"
                      >
                        <Check className="w-4 h-4" /> Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => setDisputeRecordId(record.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-100 text-amber-800 text-sm font-medium hover:bg-amber-200"
                      >
                        <AlertTriangle className="w-4 h-4" /> Dispute
                      </button>
                      <Link
                        href={getAdminRecordEditRoute(record.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-primary/40 text-primary text-sm font-medium hover:bg-primary/5"
                      >
                        <Pencil className="w-4 h-4" /> Edit (admin)
                      </Link>
                      <Link
                        href={getRecordRoute(record.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border text-sm font-medium hover:bg-slate-100"
                      >
                        View public
                      </Link>
                    </div>
                  </div>
                </div>
              </Card>
            ))}
          </div>
          <div className="flex items-center justify-between mt-6 pt-4 border-t border-border">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-border text-sm font-medium disabled:opacity-50 hover:bg-slate-100"
            >
              <ChevronLeft className="w-4 h-4" /> Previous
            </button>
            <span className="text-sm text-muted-foreground">
              Page {data.page} of {Math.ceil(data.total / limit) || 1}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => p + 1)}
              disabled={data.records.length < limit}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-border text-sm font-medium disabled:opacity-50 hover:bg-slate-100"
            >
              Next <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </>
      )}

      {disputeRecordId !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/30" onClick={() => setDisputeRecordId(null)} aria-hidden />
          <div className="relative bg-white rounded-xl shadow-xl max-w-md w-full p-6">
            <h3 className="text-lg font-semibold mb-2">Dispute record</h3>
            <p className="text-sm text-muted-foreground mb-4">
              Add a note explaining the dispute. The record will be marked as disputed.
            </p>
            <textarea
              value={disputeNote}
              onChange={(e) => setDisputeNote(e.target.value)}
              placeholder="Reason for dispute..."
              className="w-full min-h-[100px] px-3 py-2 border border-border rounded-lg text-sm resize-y"
              autoFocus
            />
            <div className="flex gap-2 mt-4 justify-end">
              <button
                type="button"
                onClick={() => setDisputeRecordId(null)}
                className="px-4 py-2 rounded-lg border border-border text-sm font-medium hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (disputeNote.trim()) {
                    updateStatus.mutate({
                      recordId: disputeRecordId,
                      status: "disputed",
                      note: disputeNote.trim(),
                    });
                  }
                }}
                disabled={!disputeNote.trim() || updateStatus.isPending}
                className="px-4 py-2 rounded-lg bg-amber-600 text-white text-sm font-medium hover:bg-amber-700 disabled:opacity-50"
              >
                {updateStatus.isPending ? "Saving…" : "Save dispute"}
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}
