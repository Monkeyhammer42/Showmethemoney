import { shortDate } from "@/lib/format";
import * as React from "react";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { Card, EmptyState, Badge } from "@/components/shared";
import { useGetWatchlist, getGetWatchlistQueryKey } from "@workspace/api-client-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, ListTodo, AlertCircle, Play, Trash2 } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { adminFetch } from "@/lib/adminFetch";

const baseUrl = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

async function triggerIngestion(watchlistId: number) {
  const res = await adminFetch(`${baseUrl}/api/admin/ingest/trigger`, {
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

async function createWatchlistEntry(payload: {
  name: string;
  url: string;
  sourceType: string;
  checkFrequency: string;
}) {
  const res = await adminFetch(`${baseUrl}/api/admin/ingest/watchlist`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || "Failed to create watchlist entry");
  }
  return res.json();
}

async function updateWatchlistEntry(payload: { id: number; isActive: boolean }) {
  const res = await adminFetch(`${baseUrl}/api/admin/ingest/watchlist/${payload.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ isActive: payload.isActive }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || "Failed to update watchlist entry");
  }
  return res.json();
}

async function deleteWatchlistEntryRequest(id: number) {
  const res = await adminFetch(`${baseUrl}/api/admin/ingest/watchlist/${id}`, { method: "DELETE" });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || "Failed to delete watchlist entry");
  }
  return res.json();
}

export default function AdminWatchlist() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data, isLoading, isError } = useGetWatchlist({
    query: { queryKey: getGetWatchlistQueryKey() },
  });
  const [form, setForm] = React.useState({
    name: "",
    url: "",
    sourceType: "electoral_commission",
    checkFrequency: "daily",
  });

  const trigger = useMutation({
    mutationFn: triggerIngestion,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: getGetWatchlistQueryKey() });
    },
    onError: (err) => {
      toast({
        title: "Failed to start ingestion",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "destructive",
      });
    },
  });

  const createEntry = useMutation({
    mutationFn: createWatchlistEntry,
    onSuccess: () => {
      setForm({ name: "", url: "", sourceType: "electoral_commission", checkFrequency: "daily" });
      queryClient.invalidateQueries({ queryKey: getGetWatchlistQueryKey() });
      toast({ title: "Watchlist entry added" });
    },
    onError: (err) => {
      toast({
        title: "Failed to add watchlist entry",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "destructive",
      });
    },
  });

  const toggleActive = useMutation({
    mutationFn: updateWatchlistEntry,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: getGetWatchlistQueryKey() });
    },
    onError: (err) => {
      toast({
        title: "Failed to update entry",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "destructive",
      });
    },
  });

  const deleteEntry = useMutation({
    mutationFn: deleteWatchlistEntryRequest,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: getGetWatchlistQueryKey() });
      toast({ title: "Watchlist entry deleted" });
    },
    onError: (err) => {
      toast({
        title: "Failed to delete entry",
        description: err instanceof Error ? err.message : "Unknown error",
        variant: "destructive",
      });
    },
  });

  return (
    <AdminLayout>
      <div className="flex items-center gap-2 mb-6">
        <ListTodo className="w-6 h-6 text-primary" />
        <h2 className="text-2xl font-serif font-bold text-foreground">Watchlist</h2>
      </div>

      <Card className="p-4 mb-6">
        <div className="font-medium text-foreground mb-2">Add source</div>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <input
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="Name"
            className="px-3 py-2 rounded border border-border bg-background text-sm"
          />
          <input
            value={form.url}
            onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))}
            placeholder="URL"
            aria-label="URL"
            className="px-3 py-2 rounded border border-border bg-background text-sm sm:col-span-2"
          />
          <select
            aria-label="Source type"
            value={form.sourceType}
            onChange={(e) => setForm((f) => ({ ...f, sourceType: e.target.value }))}
            className="px-3 py-2 rounded border border-border bg-background text-sm"
          >
            <option value="electoral_commission">electoral_commission</option>
            <option value="register_of_interests">register_of_interests</option>
            <option value="appg_register">appg_register</option>
            <option value="companies_house">companies_house</option>
            <option value="parliamentary_record">parliamentary_record</option>
            <option value="lobbying_register">lobbying_register</option>
            <option value="manual_entry">manual_entry</option>
            <option value="other">other</option>
          </select>
          <select
            aria-label="Check frequency"
            value={form.checkFrequency}
            onChange={(e) => setForm((f) => ({ ...f, checkFrequency: e.target.value }))}
            className="px-3 py-2 rounded border border-border bg-background text-sm"
          >
            <option value="daily">daily</option>
            <option value="weekly">weekly</option>
            <option value="monthly">monthly</option>
          </select>
          <button
            type="button"
            disabled={createEntry.isPending || !form.name.trim() || !form.url.trim()}
            onClick={() => createEntry.mutate({ ...form })}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 disabled:opacity-50"
          >
            {createEntry.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            Add
          </button>
        </div>
        <div className="mt-2 text-xs text-muted-foreground">
          Adding entries is safe. Only Electoral Commission is wired for in-process ingestion right now; other source types will show as “not wired” until adapters are added.
        </div>
      </Card>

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
            <Card key={entry.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="font-medium text-foreground">{entry.name}</div>
                <div className="text-sm text-muted-foreground truncate">{entry.url}</div>
                <div className="flex flex-wrap gap-2 mt-2">
                  <Badge variant="outline">{entry.sourceType}</Badge>
                  <Badge variant="neutral">{entry.checkFrequency}</Badge>
                  <Badge variant={entry.isActive ? "success" : "outline"}>
                    {entry.isActive ? "active" : "inactive"}
                  </Badge>
                  {entry.lastCheckedAt && (
                    <span className="text-xs text-muted-foreground">
                      Last checked: {shortDate(entry.lastCheckedAt)}
                    </span>
                  )}
                </div>
              </div>
              <div className="shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const ok = window.confirm(
                      `Delete watchlist entry \"${entry.name}\"? This removes it from the watchlist but keeps past ingestion runs/history.`
                    );
                    if (ok) deleteEntry.mutate(entry.id);
                  }}
                  disabled={deleteEntry.isPending}
                  className="mr-2 inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-background text-sm font-medium hover:bg-muted disabled:opacity-50"
                  title="Delete (keeps history)"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <label className="mr-3 inline-flex items-center gap-2 text-sm text-muted-foreground">
                  <Switch
                    checked={entry.isActive}
                    onCheckedChange={(checked) => toggleActive.mutate({ id: entry.id, isActive: checked })}
                    disabled={toggleActive.isPending}
                  />
                  Active
                </label>
                <button
                  type="button"
                  onClick={() => trigger.mutate(entry.id)}
                  disabled={trigger.isPending || !entry.isActive}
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
