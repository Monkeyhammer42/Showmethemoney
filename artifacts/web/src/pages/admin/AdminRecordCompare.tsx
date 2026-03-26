import React, { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { Card } from "@/components/shared";
import { adminFetch } from "@/lib/adminFetch";
import { formatRecordTypeLabel } from "@/lib/format";
import { getAdminRecordEditRoute, getRecordRoute } from "@/lib/routes";
import { Loader2, GitCompare, Search } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

const baseUrl = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

type AdminRecord = {
  id: number;
  title: string;
  summary: string | null;
  recordType: string;
  date: string | null;
  amount: string | null;
  reviewStatus: string;
  ecRef: string | null;
  source: { id: number; name: string; sourceType: string };
  donationDetail: {
    donorName: string;
    donorType: string | null;
    amount: string;
    receivedDate: string | null;
    acceptedDate: string | null;
  } | null;
};

type SearchHit = { id: number; title: string; recordType: string; reviewStatus: string };

function RecordSearchPicker({
  label,
  selectedId,
  onSelect,
}: {
  label: string;
  selectedId: number | null;
  onSelect: (id: number | null) => void;
}) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);

  const runSearch = useCallback(async () => {
    const term = q.trim();
    if (!term) {
      setHits([]);
      return;
    }
    setSearching(true);
    try {
      const res = await adminFetch(`${baseUrl}/api/admin/records/search?q=${encodeURIComponent(term)}&limit=15`);
      if (!res.ok) throw new Error("Search failed");
      const data = (await res.json()) as { records: SearchHit[] };
      setHits(data.records);
    } catch {
      setHits([]);
    } finally {
      setSearching(false);
    }
  }, [q]);

  return (
    <div className="rounded-lg border border-border p-3 bg-white">
      <div className="text-xs font-medium text-muted-foreground mb-2">{label}</div>
      {selectedId != null ? (
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-mono">#{selectedId}</span>
          <button type="button" onClick={() => onSelect(null)} className="text-xs text-primary hover:underline">
            Clear
          </button>
        </div>
      ) : (
        <>
          <div className="flex gap-2">
            <input
              className="flex-1 rounded border border-border px-2 py-1.5 text-sm"
              placeholder="Search title, EC ref, or id…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), void runSearch())}
            />
            <button
              type="button"
              onClick={() => void runSearch()}
              disabled={searching}
              className="px-3 py-1.5 rounded bg-slate-100 text-sm font-medium hover:bg-slate-200"
            >
              {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            </button>
          </div>
          {hits.length > 0 && (
            <ul className="mt-2 max-h-40 overflow-y-auto border border-border rounded divide-y divide-border">
              {hits.map((h) => (
                <li key={h.id}>
                  <button
                    type="button"
                    className="w-full text-left px-2 py-1.5 text-xs hover:bg-slate-50"
                    onClick={() => {
                      onSelect(h.id);
                      setHits([]);
                      setQ("");
                    }}
                  >
                    <span className="font-mono text-primary">#{h.id}</span> {h.title.slice(0, 80)}
                    {h.title.length > 80 ? "…" : ""}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

export default function AdminRecordCompare() {
  const { toast } = useToast();
  const [idA, setIdA] = useState<number | null>(null);
  const [idB, setIdB] = useState<number | null>(null);
  const [left, setLeft] = useState<AdminRecord | null>(null);
  const [right, setRight] = useState<AdminRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dismissing, setDismissing] = useState(false);

  useEffect(() => {
    if (idA == null || idB == null || idA === idB) {
      setLeft(null);
      setRight(null);
      setError(idA != null && idB != null && idA === idB ? "Choose two different records" : null);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const [ra, rb] = await Promise.all([
          adminFetch(`${baseUrl}/api/admin/records/${idA}`),
          adminFetch(`${baseUrl}/api/admin/records/${idB}`),
        ]);
        if (!ra.ok || !rb.ok) throw new Error("Could not load one or both records");
        const ja = (await ra.json()) as AdminRecord;
        const jb = (await rb.json()) as AdminRecord;
        if (!cancelled) {
          setLeft(ja);
          setRight(jb);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Load failed");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [idA, idB]);

  async function markNotDuplicates() {
    if (idA == null || idB == null) return;
    setDismissing(true);
    try {
      const res = await adminFetch(`${baseUrl}/api/admin/verification/dismiss-duplicate-pair`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ recordIdA: idA, recordIdB: idB }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error || res.statusText);
      }
      toast({ title: "Marked as not duplicates", description: "This pair will be hidden from the duplicate report when it is a two-record group." });
    } catch (e) {
      toast({
        title: "Could not save dismissal",
        description: e instanceof Error ? e.message : "Error",
        variant: "destructive",
      });
    } finally {
      setDismissing(false);
    }
  }

  function row(label: string, va: string | null | undefined, vb: string | null | undefined, highlight = false) {
    const same = va === vb;
    return (
      <tr className={!same && highlight ? "bg-amber-50/80" : ""}>
        <td className="py-2 pr-4 text-xs font-medium text-muted-foreground align-top w-36">{label}</td>
        <td className="py-2 pr-3 text-sm border-r border-border align-top">{va ?? "—"}</td>
        <td className="py-2 text-sm align-top">{vb ?? "—"}</td>
      </tr>
    );
  }

  return (
    <AdminLayout>
      <div className="flex items-center gap-2 mb-2">
        <GitCompare className="w-6 h-6 text-primary" />
        <h2 className="text-2xl font-serif font-bold text-foreground">Compare records</h2>
      </div>
      <p className="text-sm text-muted-foreground mb-4">
        Search and pick two records. Edit either row to fix data or mark a false-positive duplicate pair.
      </p>

      <div className="grid md:grid-cols-2 gap-4 mb-6">
        <RecordSearchPicker label="Record A" selectedId={idA} onSelect={setIdA} />
        <RecordSearchPicker label="Record B" selectedId={idB} onSelect={setIdB} />
      </div>

      {loading && (
        <div className="py-12 flex justify-center">
          <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
        </div>
      )}
      {error && <p className="text-sm text-red-600 mb-4">{error}</p>}

      {left && right && (
        <>
          <div className="mb-4">
            <button
              type="button"
              disabled={dismissing}
              onClick={() => void markNotDuplicates()}
              className="px-4 py-2 rounded-lg border border-border text-sm font-medium hover:bg-slate-50 disabled:opacity-50"
            >
              {dismissing ? "Saving…" : "Mark these two as not duplicates"}
            </button>
          </div>
          <Card className="p-4 overflow-x-auto">
            <div className="flex gap-4 mb-4 text-sm">
              <div>
                <span className="text-muted-foreground">Record A</span>{" "}
                <Link href={getAdminRecordEditRoute(left.id)} className="font-medium text-primary hover:underline">
                  #{left.id} (edit)
                </Link>{" "}
                ·{" "}
                <Link href={getRecordRoute(left.id)} className="text-muted-foreground hover:underline">
                  public
                </Link>
              </div>
              <div>
                <span className="text-muted-foreground">Record B</span>{" "}
                <Link href={getAdminRecordEditRoute(right.id)} className="font-medium text-primary hover:underline">
                  #{right.id} (edit)
                </Link>{" "}
                ·{" "}
                <Link href={getRecordRoute(right.id)} className="text-muted-foreground hover:underline">
                  public
                </Link>
              </div>
            </div>
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-border">
                  <th className="py-2 text-xs text-muted-foreground">Field</th>
                  <th className="py-2 text-xs text-muted-foreground">A</th>
                  <th className="py-2 text-xs text-muted-foreground">B</th>
                </tr>
              </thead>
              <tbody>
                {row("Type", formatRecordTypeLabel(left.recordType), formatRecordTypeLabel(right.recordType), true)}
                {row("Review", left.reviewStatus, right.reviewStatus, true)}
                {row("Title", left.title, right.title, true)}
                {row("Summary", left.summary, right.summary, true)}
                {row("Date", left.date?.slice(0, 10) ?? null, right.date?.slice(0, 10) ?? null, true)}
                {row("Amount", left.amount, right.amount, true)}
                {row("EC ref", left.ecRef, right.ecRef, true)}
                {row("Source", left.source?.name, right.source?.name, true)}
                {left.recordType === "donation" && right.recordType === "donation" && (
                  <>
                    {row("Donor", left.donationDetail?.donorName, right.donationDetail?.donorName, true)}
                    {row("Donation £", left.donationDetail?.amount, right.donationDetail?.amount, true)}
                  </>
                )}
              </tbody>
            </table>
          </Card>
        </>
      )}
    </AdminLayout>
  );
}
