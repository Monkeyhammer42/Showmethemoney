import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Loader2, Merge, Unlink, Copy } from "lucide-react";
import { Card, Badge, EmptyState } from "@/components/shared";
import { adminFetch } from "@/lib/adminFetch";
import { getPersonRoute, getOrganisationRoute } from "@/lib/routes";

const baseUrl = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

type Side = {
  id: number;
  name: string;
  slug: string;
  detail: string | null;
  identifiers: string[];
  recordCount: number;
};

type Suggestion = {
  id: number;
  entityType: "person" | "organisation";
  reason: string;
  confidenceBand: string;
  createdAt: string;
  a: Side;
  b: Side;
};

type SuggestionsResponse = { total: number; items: Suggestion[] };

/**
 * Review queue for possible duplicates written by importers.
 * Importers never merge on name; a person decides here.
 */
export function DuplicateSuggestionsPanel() {
  const qc = useQueryClient();
  const [entityType, setEntityType] = useState<"" | "person" | "organisation">("");
  const [message, setMessage] = useState<string | null>(null);

  const { data, isLoading, isError, error } = useQuery<SuggestionsResponse>({
    queryKey: ["admin-duplicate-suggestions", entityType],
    queryFn: async () => {
      const qs = entityType ? `?entityType=${entityType}` : "";
      const res = await adminFetch(`${baseUrl}/api/admin/verification/duplicate-suggestions${qs}`);
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return res.json();
    },
  });

  const reject = useMutation({
    mutationFn: async (id: number) => {
      const res = await adminFetch(`${baseUrl}/api/admin/verification/duplicate-suggestions/${id}/reject`, { method: "POST" });
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
    },
    onSuccess: () => {
      setMessage("Marked as different — nothing merged.");
      qc.invalidateQueries({ queryKey: ["admin-duplicate-suggestions"] });
    },
    onError: (e) => setMessage(e instanceof Error ? e.message : "Failed"),
  });

  const merge = useMutation({
    mutationFn: async (args: { type: "person" | "organisation"; keepId: number; mergeId: number }) => {
      const path = args.type === "person" ? "merge-people" : "merge-organisations";
      const res = await adminFetch(`${baseUrl}/api/admin/verification/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keepId: args.keepId, mergeId: args.mergeId }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error((body as { error?: string }).error ?? res.statusText);
      }
    },
    onSuccess: () => {
      setMessage("Merged.");
      qc.invalidateQueries({ queryKey: ["admin-duplicate-suggestions"] });
      qc.invalidateQueries({ queryKey: ["admin", "verification"] });
    },
    onError: (e) => setMessage(e instanceof Error ? e.message : "Merge failed"),
  });

  const route = (t: Suggestion["entityType"], slug: string) => (t === "person" ? getPersonRoute(slug) : getOrganisationRoute(slug));

  const sideCard = (s: Suggestion, side: Side) => (
    <div className="flex-1 min-w-0 rounded-lg border border-border p-3">
      <Link href={route(s.entityType, side.slug)} className="font-medium text-primary hover:underline">
        {side.name}
      </Link>
      <div className="text-xs text-muted-foreground mt-0.5">#{side.id} · {side.recordCount} records</div>
      {side.detail && <div className="text-xs text-muted-foreground mt-0.5">{side.detail}</div>}
      <div className="mt-2 flex flex-wrap gap-1">
        {side.identifiers.length === 0 ? (
          <Badge variant="neutral" title="No register-issued identifier — matched on name only">Name only</Badge>
        ) : (
          side.identifiers.map((i) => (
            <Badge key={i} variant="outline">{i}</Badge>
          ))
        )}
      </div>
    </div>
  );

  return (
    <Card className="p-4 mb-6">
      <div className="flex items-center justify-between gap-3 mb-2">
        <h3 className="font-semibold flex items-center gap-2">
          <Copy className="w-4 h-4" /> Possible duplicates from imports
          {data && <Badge variant="warning">{data.total} to review</Badge>}
        </h3>
        <select
          value={entityType}
          onChange={(e) => setEntityType(e.target.value as typeof entityType)}
          className="text-sm border border-border rounded-md px-2 py-1 bg-background"
          aria-label="Filter by entity type"
        >
          <option value="">People and organisations</option>
          <option value="person">People</option>
          <option value="organisation">Organisations</option>
        </select>
      </div>
      <p className="text-sm text-muted-foreground mb-4">
        Importers never merge records because names match. Each pair below shares a name. Check the identifiers and
        records, then merge them only if you are sure they are the same, or mark them as different.
      </p>
      {message && <p className="text-sm mb-3" role="status">{message}</p>}
      {isLoading && <Loader2 className="w-5 h-5 animate-spin" />}
      {isError && <p className="text-sm text-red-700">{error instanceof Error ? error.message : "Failed to load"}</p>}
      {data && data.items.length === 0 && (
        <EmptyState title="Nothing to review" description="No open possible-duplicate pairs." />
      )}
      <ul className="space-y-3">
        {data?.items.map((s) => (
          <li key={s.id} className="rounded-lg bg-muted/40 p-3">
            <div className="flex flex-col md:flex-row gap-3">
              {sideCard(s, s.a)}
              {sideCard(s, s.b)}
            </div>
            <div className="mt-2 text-xs text-muted-foreground">{s.reason}</div>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                className="inline-flex items-center gap-1 text-sm px-3 py-1 rounded-md border border-border hover:bg-muted"
                disabled={merge.isPending}
                onClick={() => {
                  if (window.confirm(`Merge #${s.b.id} into #${s.a.id} (${s.a.name})? This moves all records and cannot be undone.`)) {
                    merge.mutate({ type: s.entityType, keepId: s.a.id, mergeId: s.b.id });
                  }
                }}
              >
                <Merge className="w-4 h-4" /> Same — keep #{s.a.id}
              </button>
              <button
                type="button"
                className="inline-flex items-center gap-1 text-sm px-3 py-1 rounded-md border border-border hover:bg-muted"
                disabled={merge.isPending}
                onClick={() => {
                  if (window.confirm(`Merge #${s.a.id} into #${s.b.id} (${s.b.name})? This moves all records and cannot be undone.`)) {
                    merge.mutate({ type: s.entityType, keepId: s.b.id, mergeId: s.a.id });
                  }
                }}
              >
                <Merge className="w-4 h-4" /> Same — keep #{s.b.id}
              </button>
              <button
                type="button"
                className="inline-flex items-center gap-1 text-sm px-3 py-1 rounded-md border border-border hover:bg-muted"
                disabled={reject.isPending}
                onClick={() => reject.mutate(s.id)}
              >
                <Unlink className="w-4 h-4" /> Different — keep separate
              </button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
