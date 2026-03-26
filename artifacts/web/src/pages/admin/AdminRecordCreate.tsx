import React, { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { Card } from "@/components/shared";
import { Loader2 } from "lucide-react";
import { getAdminRecordEditRoute } from "@/lib/routes";
import { adminFetch } from "@/lib/adminFetch";

const baseUrl = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

export default function AdminRecordCreate() {
  const [, setLocation] = useLocation();
  const [sources, setSources] = useState<Array<{ id: number; name: string; sourceType: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [sourceId, setSourceId] = useState("");
  const [title, setTitle] = useState("");
  const [recordType, setRecordType] = useState("donation");
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await adminFetch(`${baseUrl}/api/admin/sources/brief`);
        if (!res.ok) throw new Error(await res.text());
        const data = (await res.json()) as { sources: typeof sources };
        setSources(data.sources);
        if (data.sources[0]) setSourceId(String(data.sources[0].id));
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Failed to load sources");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErr(null);
    try {
      const sid = parseInt(sourceId, 10);
      if (!Number.isFinite(sid) || sid <= 0 || !title.trim()) {
        setErr("Choose a source and enter a title.");
        return;
      }
      const res = await adminFetch(`${baseUrl}/api/admin/records`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceId: sid, title: title.trim(), recordType }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || res.statusText);
      }
      const data = (await res.json()) as { id: number };
      setLocation(getAdminRecordEditRoute(data.id));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Create failed");
    } finally {
      setSubmitting(false);
    }
  }

  const inputCls =
    "w-full rounded-md border border-border bg-white px-3 py-2 text-sm text-foreground shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/30";

  return (
    <AdminLayout>
      <h2 className="text-xl font-semibold text-foreground mb-4">Create record</h2>
      <p className="text-sm text-muted-foreground mb-6">
        Creates a stub row with your chosen source. Open the editor next to add amounts, EC ref, and entity links.
      </p>
      {loading ? (
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      ) : (
        <Card className="p-6 max-w-lg">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs text-muted-foreground mb-1">Source</label>
              <select className={inputCls} value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.sourceType})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-muted-foreground mb-1">Record type</label>
              <select className={inputCls} value={recordType} onChange={(e) => setRecordType(e.target.value)}>
                <option value="donation">donation</option>
                <option value="interest">interest</option>
                <option value="travel">travel</option>
                <option value="appg_officer">appg_officer</option>
                <option value="appg_support">appg_support</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-muted-foreground mb-1">Title</label>
              <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} required />
            </div>
            {err && <p className="text-sm text-red-600">{err}</p>}
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 disabled:opacity-50"
            >
              {submitting ? "Creating…" : "Create and edit"}
            </button>
          </form>
        </Card>
      )}
    </AdminLayout>
  );
}
