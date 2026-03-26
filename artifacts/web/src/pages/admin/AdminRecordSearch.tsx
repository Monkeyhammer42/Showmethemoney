import React, { useEffect, useState } from "react";
import { Link } from "wouter";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { Card, Badge } from "@/components/shared";
import { adminFetch } from "@/lib/adminFetch";
import { formatRecordTypeLabel } from "@/lib/format";
import { getAdminRecordEditRoute } from "@/lib/routes";
import { Loader2, Search } from "lucide-react";

const baseUrl = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

type Row = {
  id: number;
  title: string;
  recordType: string;
  date: string | null;
  reviewStatus: string;
  sourceName: string | null;
};

export default function AdminRecordSearch() {
  const [q, setQ] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const limit = 20;

  useEffect(() => {
    if (!submitted.trim()) {
      setRows([]);
      setTotal(0);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ q: submitted.trim(), page: String(page), limit: String(limit) });
        const res = await adminFetch(`${baseUrl}/api/admin/records/search?${params}`);
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(data.error || res.statusText);
        }
        const data = (await res.json()) as { records: Row[]; total: number };
        if (!cancelled) {
          setRows(data.records);
          setTotal(data.total);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Search failed");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [submitted, page]);

  function onSearch(e: React.FormEvent) {
    e.preventDefault();
    setPage(1);
    setSubmitted(q.trim());
  }

  return (
    <AdminLayout>
      <div className="flex items-center gap-2 mb-6">
        <Search className="w-6 h-6 text-primary" />
        <h2 className="text-2xl font-serif font-bold text-foreground">Search records</h2>
      </div>
      <p className="text-sm text-muted-foreground mb-4">
        Find any record by title, summary, EC reference, or numeric id — including approved rows — then open in the editor.
      </p>

      <form onSubmit={onSearch} className="flex flex-col sm:flex-row gap-3 mb-6">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search…"
          className="flex-1 rounded-lg border border-border px-3 py-2 text-sm"
        />
        <button
          type="submit"
          className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium"
        >
          Search
        </button>
      </form>

      {loading && (
        <div className="py-12 flex justify-center text-muted-foreground">
          <Loader2 className="w-8 h-8 animate-spin" />
        </div>
      )}
      {error && <p className="text-sm text-red-600 mb-4">{error}</p>}

      {!loading && submitted && rows.length === 0 && <p className="text-sm text-muted-foreground">No matches.</p>}

      {rows.length > 0 && (
        <Card className="overflow-hidden">
          <div className="text-sm text-muted-foreground px-4 py-2 border-b border-border">
            {total} result{total === 1 ? "" : "s"}
          </div>
          <ul className="divide-y divide-border">
            {rows.map((r) => (
              <li key={r.id} className="px-4 py-3 flex flex-wrap items-center gap-2 justify-between">
                <div className="min-w-0">
                  <div className="font-medium text-foreground truncate">{r.title}</div>
                  <div className="text-xs text-muted-foreground mt-0.5">
                    <Badge variant="neutral" className="mr-2">
                      {formatRecordTypeLabel(r.recordType)}
                    </Badge>
                    {r.reviewStatus} · {r.sourceName ?? "—"} · {r.date ? r.date.slice(0, 10) : "no date"}
                  </div>
                </div>
                <Link
                  href={getAdminRecordEditRoute(r.id)}
                  className="text-sm font-medium text-primary hover:underline shrink-0"
                >
                  Edit
                </Link>
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between px-4 py-3 border-t border-border">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="text-sm text-primary disabled:opacity-40"
            >
              Previous
            </button>
            <span className="text-xs text-muted-foreground">
              Page {page} · {limit} per page
            </span>
            <button
              type="button"
              disabled={page * limit >= total}
              onClick={() => setPage((p) => p + 1)}
              className="text-sm text-primary disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </Card>
      )}
    </AdminLayout>
  );
}
