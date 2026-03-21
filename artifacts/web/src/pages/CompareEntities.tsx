import * as React from "react";
import { Container, Card, Badge, EmptyState } from "@/components/shared";
import { Link, useSearch } from "wouter";
import { Loader2, Download, ArrowRight, AlertCircle, Copy } from "lucide-react";
import { SaveInvestigationButton } from "@/components/SaveInvestigationButton";

type EntityType = "person" | "organisation" | "appg";

type CompareResponse = {
  left: { entityType: EntityType; entityId: number; totalRecords: number; donations: number; interests: number; travel: number };
  right: { entityType: EntityType; entityId: number; totalRecords: number; donations: number; interests: number; travel: number };
  sharedOrganisations: Array<{
    organisationId: number;
    organisationName: string;
    organisationSlug: string;
    evidenceBand: "High" | "Medium" | "Low";
    donationCount: number;
    interestCount: number;
    totalAmount: string;
  }>;
};

function evidenceVariant(band: "High" | "Medium" | "Low") {
  return band === "High" ? "success" : band === "Medium" ? "warning" : "neutral";
}

export default function CompareEntities() {
  const searchString = useSearch();
  const params = new URLSearchParams(searchString);
  const [left, setLeft] = React.useState(() => params.get("left") || "person:1");
  const [right, setRight] = React.useState(() => params.get("right") || "person:2");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<CompareResponse | null>(null);
  const [exporting, setExporting] = React.useState(false);

  const onCompare = async () => {
    const leftOk = left.includes(":");
    const rightOk = right.includes(":");
    if (!leftOk || !rightOk) {
      setError("Use `person:123` / `organisation:456` / `appg:789`.");
      return;
    }
    setError(null);
    setLoading(true);
    setResult(null);
    try {
      const res = await fetch(`/api/compare?left=${encodeURIComponent(left)}&right=${encodeURIComponent(right)}`);
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      setResult((await res.json()) as CompareResponse);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  };

  const onExport = async (format: "json" | "csv") => {
    if (!result) return;
    setExporting(true);
    try {
      const res = await fetch(
        `/api/export/compare?left=${encodeURIComponent(left)}&right=${encodeURIComponent(right)}&format=${encodeURIComponent(format)}`,
      );
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      const payload = await res.json();
      if (format === "csv") {
        const csv = payload.csv as string;
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `compare_${left}_vs_${right}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        return;
      }
      const data = payload.data ?? payload;
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `compare_${left}_vs_${right}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Export failed");
    } finally {
      setExporting(false);
    }
  };

  return (
    <Container className="pb-24">
      <div className="py-10">
        <h1 className="text-4xl font-serif font-bold text-foreground">Compare</h1>
        <p className="mt-3 text-sm text-muted-foreground max-w-3xl">
          Side-by-side totals and shared connections. Use entity refs like <code className="text-xs bg-muted px-1 rounded">person:123</code> or <code className="text-xs bg-muted px-1 rounded">organisation:456</code>.
        </p>
      </div>

      <Card className="p-5 mb-10">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
          <div className="md:col-span-2">
            <label className="text-xs text-muted-foreground">Left</label>
            <input
              value={left}
              onChange={(e) => setLeft(e.target.value)}
              className="mt-1 w-full rounded-xl border border-border/50 bg-background px-3 py-2 text-sm"
              placeholder="person:123"
            />
          </div>
          <div className="md:col-span-2">
            <label className="text-xs text-muted-foreground">Right</label>
            <input
              value={right}
              onChange={(e) => setRight(e.target.value)}
              className="mt-1 w-full rounded-xl border border-border/50 bg-background px-3 py-2 text-sm"
              placeholder="organisation:456"
            />
          </div>
          <div className="md:col-span-1 flex justify-end gap-2 flex-wrap">
            <button
              onClick={onCompare}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-70"
              disabled={loading}
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
              Compare
            </button>
            <SaveInvestigationButton
              type="compare"
              payload={{ left, right }}
              defaultName={`Compare ${left} vs ${right}`}
            />
            <button
              type="button"
              onClick={() => {
                const url = `${window.location.origin}${window.location.pathname}?left=${encodeURIComponent(left)}&right=${encodeURIComponent(right)}`;
                navigator.clipboard.writeText(url);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border text-sm hover:bg-muted/50"
              title="Copy shareable link"
            >
              <Copy className="w-4 h-4" /> Copy link
            </button>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between gap-3">
          {error && (
            <div className="text-sm text-red-900 flex items-center gap-2">
              <AlertCircle className="w-4 h-4" />
              {error}
            </div>
          )}
          <div className="flex items-center gap-2">
            <button
              onClick={() => onExport("json")}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-border/50 hover:bg-slate-50 bg-background"
              disabled={exporting || !result}
            >
              <Download className="w-4 h-4" /> Export JSON
            </button>
            <button
              onClick={() => onExport("csv")}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-border/50 hover:bg-slate-50 bg-background"
              disabled={exporting || !result}
            >
              <Download className="w-4 h-4" /> Export CSV
            </button>
          </div>
        </div>
      </Card>

      {!loading && !result && !error && (
        <EmptyState
          title="Choose two entities"
          description="Enter refs (e.g. person:1 and organisation:5) and click Compare."
        />
      )}

      {result && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-8">
            <Card className="p-5">
              <div className="text-sm font-semibold text-foreground">Left overview</div>
              <div className="mt-2 text-sm text-muted-foreground">
                Type: <span className="text-foreground font-medium">{result.left.entityType}</span>
                <br />
                ID: <span className="text-foreground font-medium">#{result.left.entityId}</span>
              </div>
              <div className="mt-4 space-y-1 text-sm">
                <div>
                  Total records: <span className="font-medium">{result.left.totalRecords}</span>
                </div>
                <div>
                  Donations: <span className="font-medium">{result.left.donations}</span> · Interests:{" "}
                  <span className="font-medium">{result.left.interests}</span> · Travel:{" "}
                  <span className="font-medium">{result.left.travel}</span>
                </div>
              </div>
            </Card>
            <Card className="p-5">
              <div className="text-sm font-semibold text-foreground">Right overview</div>
              <div className="mt-2 text-sm text-muted-foreground">
                Type: <span className="text-foreground font-medium">{result.right.entityType}</span>
                <br />
                ID: <span className="text-foreground font-medium">#{result.right.entityId}</span>
              </div>
              <div className="mt-4 space-y-1 text-sm">
                <div>
                  Total records: <span className="font-medium">{result.right.totalRecords}</span>
                </div>
                <div>
                  Donations: <span className="font-medium">{result.right.donations}</span> · Interests:{" "}
                  <span className="font-medium">{result.right.interests}</span> · Travel:{" "}
                  <span className="font-medium">{result.right.travel}</span>
                </div>
              </div>
            </Card>
          </div>

          <Card className="p-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-foreground">Shared organisations</div>
                <div className="mt-1 text-xs text-muted-foreground">
                  v1: shared organisations derived from donation/interest records for person-person comparisons.
                </div>
              </div>
              <Badge variant="neutral">v1</Badge>
            </div>

            {!result.sharedOrganisations.length ? (
              <EmptyState title="No shared organisations" description="No shared intermediaries between these two entities." />
            ) : (
              <ul className="mt-4 space-y-3">
                {result.sharedOrganisations.map((o) => (
                  <li key={o.organisationId} className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <Link
                        href={`/organisation/${o.organisationSlug}`}
                        className="text-sm font-medium text-primary hover:underline"
                      >
                        {o.organisationName}
                      </Link>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {o.donationCount} donations · {o.interestCount} interests
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-semibold text-emerald-700">{o.totalAmount}</div>
                      <div className="mt-2">
                        <Badge variant={evidenceVariant(o.evidenceBand)}>{o.evidenceBand}</Badge>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </Container>
  );
}

