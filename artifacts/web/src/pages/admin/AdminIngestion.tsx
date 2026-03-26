import React, { useState } from "react";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { Card, Badge, EmptyState } from "@/components/shared";
import {
  useGetIngestionRuns,
  useGetIngestionRunDetail,
  getGetIngestionRunsQueryKey,
  getGetIngestionRunDetailQueryKey,
} from "@workspace/api-client-react";
import { Loader2, History, AlertCircle, ChevronLeft, ChevronRight, X, Download } from "lucide-react";
import { formatDateTime } from "@/lib/format";
import { adminFetch } from "@/lib/adminFetch";

const baseUrl = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

function statusVariant(status: string): "success" | "warning" | "danger" | "neutral" {
  switch (status) {
    case "completed":
      return "success";
    case "failed":
      return "danger";
    case "running":
    case "pending":
      return "warning";
    default:
      return "neutral";
  }
}

export default function AdminIngestion() {
  const [page, setPage] = useState(1);
  const [drawerRunId, setDrawerRunId] = useState<number | null>(null);
  const [csvUrl, setCsvUrl] = useState("");
  const [enableFallback, setEnableFallback] = useState(false);
  const [fallbackCouncilName, setFallbackCouncilName] = useState("");
  const [cleanupBeforeImport, setCleanupBeforeImport] = useState(false);
  const [launchingLocalImport, setLaunchingLocalImport] = useState(false);
  const [launchMessage, setLaunchMessage] = useState<string | null>(null);
  const limit = 20;

  const { data, isLoading, isError } = useGetIngestionRuns(
    { page, limit },
    { query: { queryKey: getGetIngestionRunsQueryKey({ page, limit }) } }
  );

  async function triggerLocalMembersImport() {
    setLaunchingLocalImport(true);
    setLaunchMessage(null);
    try {
      const res = await adminFetch(`${baseUrl}/api/admin/ingest/local-members`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          csvUrl: csvUrl.trim() || undefined,
          enableFallback,
          fallbackCouncilName: enableFallback ? fallbackCouncilName.trim() || undefined : undefined,
          cleanupBeforeImport,
        }),
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => res.statusText);
        throw new Error(txt || "Failed to start local members import");
      }
      setLaunchMessage("Local members import started. Refresh in 10-30 seconds to see new run items.");
    } catch (err) {
      setLaunchMessage(err instanceof Error ? err.message : "Failed to start local members import");
    } finally {
      setLaunchingLocalImport(false);
    }
  }

  return (
    <AdminLayout>
      <div className="flex items-center gap-2 mb-6">
        <History className="w-6 h-6 text-primary" />
        <h2 className="text-2xl font-serif font-bold text-foreground">Ingestion history</h2>
      </div>

      <Card className="p-5 mb-6">
        <h3 className="text-lg font-semibold text-foreground mb-1">Local members import (admin)</h3>
        <p className="text-sm text-muted-foreground mb-4">
          Run local members import with explicit options. Fallback council is off by default and applied only for this run when enabled.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="block">
            <span className="text-sm font-medium text-foreground">CSV URL override (optional)</span>
            <input
              type="text"
              value={csvUrl}
              onChange={(e) => setCsvUrl(e.target.value)}
              placeholder="https://..."
              className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-sm"
            />
          </label>
          <label className="flex items-center gap-2 mt-6 md:mt-0">
            <input
              type="checkbox"
              checked={cleanupBeforeImport}
              onChange={(e) => setCleanupBeforeImport(e.target.checked)}
            />
            <span className="text-sm text-foreground">Cleanup old local-members rows before import</span>
          </label>
        </div>
        <div className="mt-3 rounded-lg border border-border p-3">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={enableFallback}
              onChange={(e) => setEnableFallback(e.target.checked)}
            />
            <span className="text-sm font-medium text-foreground">Enable council fallback (manual override)</span>
          </label>
          {enableFallback && (
            <label className="block mt-3">
              <span className="text-sm font-medium text-foreground">Fallback council name</span>
              <input
                type="text"
                value={fallbackCouncilName}
                onChange={(e) => setFallbackCouncilName(e.target.value)}
                placeholder="York"
                className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-sm"
              />
            </label>
          )}
        </div>
        <div className="mt-4 flex items-center gap-3">
          <button
            type="button"
            onClick={triggerLocalMembersImport}
            disabled={launchingLocalImport || (enableFallback && !fallbackCouncilName.trim())}
            className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium disabled:opacity-60"
          >
            {launchingLocalImport ? "Starting..." : "Run local members import"}
          </button>
          {launchMessage && <span className="text-sm text-muted-foreground">{launchMessage}</span>}
        </div>
      </Card>

      {isLoading && (
        <div className="py-12 flex flex-col items-center justify-center text-muted-foreground">
          <Loader2 className="w-10 h-10 animate-spin mb-4" />
          <p>Loading runs...</p>
        </div>
      )}

      {isError && (
        <EmptyState
          icon={AlertCircle}
          title="Failed to load ingestion runs"
          description="Check the API is running and try again."
        />
      )}

      {data && data.runs.length === 0 && (
        <EmptyState
          icon={History}
          title="No ingestion runs yet"
          description="Trigger an import from the Watchlist page."
        />
      )}

      {data && data.runs.length > 0 && (
        <>
          <div className="space-y-3">
            {data.runs.map((run) => (
              <Card
                key={run.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer hover:border-primary/30 transition-colors"
                onClick={() => setDrawerRunId(run.id)}
              >
                <div>
                  <div className="font-medium text-foreground">
                    Run #{run.id} {run.watchlistName && `· ${run.watchlistName}`}
                  </div>
                  <div className="text-sm text-muted-foreground mt-1">
                    {formatDateTime(run.startedAt || run.createdAt)} · Created {run.recordsCreated ?? 0} · Updated{" "}
                    {run.recordsUpdated ?? 0}
                    {run.recordsErrored ? ` · Errored ${run.recordsErrored}` : ""}
                  </div>
                </div>
                <Badge variant={statusVariant(run.status)}>{run.status}</Badge>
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
              disabled={data.runs.length < limit}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-border text-sm font-medium disabled:opacity-50 hover:bg-slate-100"
            >
              Next <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </>
      )}

      {drawerRunId !== null && (
        <RunDetailDrawer runId={drawerRunId} onClose={() => setDrawerRunId(null)} />
      )}
    </AdminLayout>
  );
}

function RunDetailDrawer({ runId, onClose }: { runId: number; onClose: () => void }) {
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const { data, isLoading } = useGetIngestionRunDetail(
    runId,
    { query: { queryKey: getGetIngestionRunDetailQueryKey(runId) } }
  );

  const failedItems = data?.items?.filter((i) => i.status === "failed") ?? [];

  async function downloadFailedJsonl() {
    const res = await adminFetch(`${baseUrl}/api/admin/ingest/runs/${runId}/failed-rows?format=jsonl`);
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ingestion-run-${runId}-failed.jsonl`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} aria-hidden />
      <div className="relative w-full max-w-lg bg-white shadow-xl overflow-y-auto flex flex-col max-h-full">
        <div className="sticky top-0 bg-white border-b border-border p-4 flex items-center justify-between">
          <h3 className="text-lg font-semibold">Run #{runId} details</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-slate-100 text-muted-foreground"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-4 flex-1">
          {isLoading && (
            <div className="py-8 flex justify-center">
              <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
            </div>
          )}
          {data && (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Status: <strong>{data.status}</strong> · Created {data.recordsCreated} · Updated{" "}
                {data.recordsUpdated} · Errored {data.recordsErrored}
              </p>
              {data.errorMessage && (
                <div className="p-3 rounded-lg bg-red-50 text-red-800 text-sm">{data.errorMessage}</div>
              )}
              {failedItems.length > 0 && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <h4 className="font-medium text-foreground">Failed items</h4>
                    <button
                      type="button"
                      onClick={() => void downloadFailedJsonl()}
                      className="inline-flex items-center gap-1 text-xs font-medium px-2 py-1 rounded border border-border hover:bg-slate-100"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download JSONL (raw rows)
                    </button>
                  </div>
                  <p className="text-xs text-muted-foreground mb-2">
                    Each line includes <code className="text-[10px]">rawData</code> from the source file so you can fix and
                    re-enter valid rows that failed parsing.
                  </p>
                  <ul className="space-y-2">
                    {failedItems.map((i) => (
                      <li key={i.id} className="text-sm p-2 rounded bg-slate-50 border border-border">
                        <div className="flex flex-wrap justify-between gap-2">
                          <span>
                            Row {i.rowIndex ?? "?"}: {i.errorMessage ?? "Unknown error"}
                          </span>
                          {i.rawData && (
                            <button
                              type="button"
                              className="text-xs text-primary hover:underline"
                              onClick={() => setExpandedId((cur) => (cur === i.id ? null : i.id))}
                            >
                              {expandedId === i.id ? "Hide raw" : "View raw"}
                            </button>
                          )}
                        </div>
                        {expandedId === i.id && i.rawData && (
                          <pre className="mt-2 text-[11px] overflow-x-auto whitespace-pre-wrap break-all bg-white p-2 rounded border border-border">
                            {i.rawData}
                          </pre>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
