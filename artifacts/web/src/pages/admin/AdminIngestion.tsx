import React, { useState } from "react";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { Card, Badge, EmptyState } from "@/components/shared";
import {
  useGetIngestionRuns,
  useGetIngestionRunDetail,
  getGetIngestionRunsQueryKey,
  getGetIngestionRunDetailQueryKey,
} from "@workspace/api-client-react";
import {
  Loader2,
  History,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  X,
} from "lucide-react";
import { formatDateTime } from "@/lib/format";

function statusVariant(
  status: string,
): "success" | "warning" | "danger" | "neutral" {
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
  const limit = 20;

  const { data, isLoading, isError } = useGetIngestionRuns(
    { page, limit },
    { query: { queryKey: getGetIngestionRunsQueryKey({ page, limit }) } },
  );

  return (
    <AdminLayout>
      <div className="flex items-center gap-2 mb-6">
        <History className="w-6 h-6 text-primary" />
        <h2 className="text-2xl font-serif font-bold text-foreground">
          Ingestion history
        </h2>
      </div>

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
                    Run #{run.id}{" "}
                    {run.watchlistName && `· ${run.watchlistName}`}
                  </div>
                  <div className="text-sm text-muted-foreground mt-1">
                    {formatDateTime(run.startedAt || run.createdAt)} · Created{" "}
                    {run.recordsCreated ?? 0} · Updated{" "}
                    {run.recordsUpdated ?? 0}
                    {run.recordsErrored
                      ? ` · Errored ${run.recordsErrored}`
                      : ""}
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
        <RunDetailDrawer
          runId={drawerRunId}
          onClose={() => setDrawerRunId(null)}
        />
      )}
    </AdminLayout>
  );
}

function RunDetailDrawer({
  runId,
  onClose,
}: {
  runId: number;
  onClose: () => void;
}) {
  const { data, isLoading } = useGetIngestionRunDetail(runId, {
    query: { queryKey: getGetIngestionRunDetailQueryKey(runId) },
  });

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 bg-black/30"
        onClick={onClose}
        aria-hidden
      />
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
                Status: <strong>{data.status}</strong> · Created{" "}
                {data.recordsCreated} · Updated {data.recordsUpdated} · Errored{" "}
                {data.recordsErrored}
              </p>
              {data.errorMessage && (
                <div className="p-3 rounded-lg bg-red-50 text-red-800 text-sm">
                  {data.errorMessage}
                </div>
              )}
              {data.items &&
                data.items.filter((i) => i.status === "failed").length > 0 && (
                  <div>
                    <h4 className="font-medium text-foreground mb-2">
                      Failed items
                    </h4>
                    <ul className="space-y-2">
                      {data.items
                        .filter((i) => i.status === "failed")
                        .map((i) => (
                          <li
                            key={i.id}
                            className="text-sm p-2 rounded bg-slate-50 border border-border"
                          >
                            Row {i.rowIndex ?? "?"}:{" "}
                            {i.errorMessage ?? "Unknown error"}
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
