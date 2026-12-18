import React, { useEffect, useState } from "react";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { Card, Badge } from "@/components/shared";
import { adminFetch } from "@/lib/adminFetch";
import { getAdminRecordEditRoute } from "@/lib/routes";
import { Link } from "wouter";
import { Loader2, Inbox, AlertCircle } from "lucide-react";

const baseUrl = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

type Row = {
  id: number;
  subjectType: string;
  subjectId: number | null;
  pageUrl: string;
  message: string;
  contactEmail: string | null;
  status: string;
  adminNotes: string | null;
  createdAt: string;
};

export default function AdminIssues() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<string>("open");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const limit = 25;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ page: String(page), limit: String(limit) });
        if (status) params.set("status", status);
        const res = await adminFetch(`${baseUrl}/api/admin/issue-reports?${params}`);
        if (!res.ok) throw new Error(await res.text());
        const data = (await res.json()) as { reports: Row[]; total: number };
        if (!cancelled) {
          setRows(data.reports);
          setTotal(data.total);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Failed to load");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [page, status]);

  async function patchStatus(id: number, next: string) {
    const res = await adminFetch(`${baseUrl}/api/admin/issue-reports/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: next }),
    });
    if (!res.ok) return;
    setRows((r) => r.map((x) => (x.id === id ? { ...x, status: next } : x)));
  }

  return (
    <AdminLayout>
      <div className="flex items-center gap-2 mb-6">
        <Inbox className="w-6 h-6 text-primary" />
        <h2 className="text-2xl font-serif font-bold text-foreground">Issue reports</h2>
      </div>

      <div className="flex flex-wrap gap-3 mb-6">
        {(["open", "triaged", "resolved", ""] as const).map((s) => (
          <button
            key={s || "all"}
            type="button"
            onClick={() => {
              setPage(1);
              setStatus(s);
            }}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium border ${
              status === s ? "bg-primary text-primary-foreground border-primary" : "border-border hover:bg-slate-100"
            }`}
          >
            {s === "" ? "All" : s}
          </button>
        ))}
      </div>

      {loading && (
        <div className="py-12 flex justify-center text-muted-foreground">
          <Loader2 className="w-8 h-8 animate-spin" />
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 text-red-600 text-sm">
          <AlertCircle className="w-4 h-4" /> {error}
        </div>
      )}

      {!loading && rows.length === 0 && <p className="text-sm text-muted-foreground">No reports.</p>}

      <div className="space-y-4">
        {rows.map((r) => (
          <Card key={r.id} className="p-4">
            <div className="flex flex-wrap justify-between gap-2 mb-2">
              <div className="text-sm">
                <Badge variant="neutral">{r.subjectType}</Badge>
                {r.subjectId != null && (
                  <>
                    {" "}
                    {r.subjectType === "record" ? (
                      <Link href={getAdminRecordEditRoute(r.subjectId)} className="text-primary font-medium hover:underline">
                        #{r.subjectId}
                      </Link>
                    ) : (
                      <span className="font-mono text-xs">#{r.subjectId}</span>
                    )}
                  </>
                )}
              </div>
              <span className="text-xs text-muted-foreground">{new Date(r.createdAt).toLocaleString()}</span>
            </div>
            <p className="text-sm whitespace-pre-wrap mb-2">{r.message}</p>
            <p className="text-xs text-muted-foreground break-all mb-2">{r.pageUrl}</p>
            {r.contactEmail && <p className="text-xs text-muted-foreground mb-2">Contact: {r.contactEmail}</p>}
            <div className="flex flex-wrap gap-2 items-center">
              <span className="text-xs font-medium">Status: {r.status}</span>
              <select
                aria-label="Change status"
                value={r.status}
                onChange={(e) => void patchStatus(r.id, e.target.value)}
                className="text-xs border border-border rounded px-2 py-1"
              >
                <option value="open">open</option>
                <option value="triaged">triaged</option>
                <option value="resolved">resolved</option>
              </select>
            </div>
          </Card>
        ))}
      </div>

      {total > limit && (
        <div className="mt-6 flex justify-between text-sm">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="text-primary disabled:opacity-40">
            Previous
          </button>
          <span className="text-muted-foreground">
            Page {page} · {total} total
          </span>
          <button
            type="button"
            disabled={page * limit >= total}
            onClick={() => setPage((p) => p + 1)}
            className="text-primary disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}
    </AdminLayout>
  );
}
