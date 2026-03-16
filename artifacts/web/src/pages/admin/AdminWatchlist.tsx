import React from "react";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { Card, EmptyState, Badge } from "@/components/shared";
import {
  useGetWatchlist,
  getGetWatchlistQueryKey,
} from "@workspace/api-client-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, ListTodo, AlertCircle, Play } from "lucide-react";

const baseUrl = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

async function triggerIngestion(watchlistId: number) {
  const res = await fetch(`${baseUrl}/api/admin/ingest/trigger`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sourceWatchlistId: watchlistId }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || "Failed to trigger");
  }
  return res.json();
}

export default function AdminWatchlist() {
  const queryClient = useQueryClient();
  const { data, isLoading, isError } = useGetWatchlist({
    query: { queryKey: getGetWatchlistQueryKey() },
  });
  const trigger = useMutation({
    mutationFn: triggerIngestion,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: getGetWatchlistQueryKey() });
    },
  });

  return (
    <AdminLayout>
      <div className="flex items-center gap-2 mb-6">
        <ListTodo className="w-6 h-6 text-primary" />
        <h2 className="text-2xl font-serif font-bold text-foreground">
          Watchlist
        </h2>
      </div>

      {isLoading && (
        <div className="py-12 flex flex-col items-center justify-center text-muted-foreground">
          <Loader2 className="w-10 h-10 animate-spin mb-4" />
          <p>Loading watchlist...</p>
        </div>
      )}

      {isError && (
        <EmptyState
          icon={AlertCircle}
          title="Failed to load watchlist"
          description="Check the API is running and try again."
        />
      )}

      {data && (!data.entries || data.entries.length === 0) && (
        <EmptyState
          icon={ListTodo}
          title="No watchlist entries"
          description="Add sources to the watchlist to run imports."
        />
      )}

      {data && data.entries && data.entries.length > 0 && (
        <div className="space-y-4">
          {data.entries.map((entry) => (
            <Card
              key={entry.id}
              className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="min-w-0">
                <div className="font-medium text-foreground">{entry.name}</div>
                <div className="text-sm text-muted-foreground truncate">
                  {entry.url}
                </div>
                <div className="flex flex-wrap gap-2 mt-2">
                  <Badge variant="outline">{entry.sourceType}</Badge>
                  <Badge variant="neutral">{entry.checkFrequency}</Badge>
                  {entry.lastCheckedAt && (
                    <span className="text-xs text-muted-foreground">
                      Last checked:{" "}
                      {new Date(entry.lastCheckedAt).toLocaleDateString()}
                    </span>
                  )}
                </div>
              </div>
              <div className="shrink-0">
                <button
                  type="button"
                  onClick={() => trigger.mutate(entry.id)}
                  disabled={trigger.isPending}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 disabled:opacity-50"
                >
                  {trigger.isPending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Play className="w-4 h-4" />
                  )}
                  Run now
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </AdminLayout>
  );
}
