import * as React from "react";
import { Container, Card, Badge, EmptyState } from "@/components/shared";
import { Link } from "wouter";
import { Loader2, Link2, ArrowRight, AlertCircle } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import ExplainDataPanel from "@/components/ExplainDataPanel";
// Relation type labels are shown descriptively from the edge payload.

type EntityType = "person" | "organisation" | "appg";

type GraphPathResponse = {
  from: { entityType: EntityType; entityId: number };
  to: { entityType: EntityType; entityId: number };
  maxDepth: number;
  path: null | {
    nodes: Array<{ entityType: EntityType; entityId: number; name: string }>;
    edges: Array<{
      from: { entityType: EntityType; entityId: number };
      to: { entityType: EntityType; entityId: number };
      relationType: string;
      label: string | null;
      directness: string;
      confidenceBand: string;
      reviewStatus: string;
      recordId: number;
      recordTitle: string;
      recordDate: string | null;
      sourceId: number;
      sourceName: string;
    }>;
  };
};

type SharedIntermediariesResponse = {
  intermediaries: Array<{
    organisationId: number;
    organisationName: string;
    organisationSlug: string;
    evidenceBand: "High" | "Medium" | "Low";
    donationCount: number;
    interestCount: number;
    totalAmount: string;
    connectedPeopleCount?: number;
  }>;
};

function evidenceBadgeVariant(band: "High" | "Medium" | "Low") {
  if (band === "High") return "success";
  if (band === "Medium") return "warning";
  return "neutral";
}

function parseEntityString(s: string): { entityType: EntityType; entityId: number } | null {
  const parts = s.split(":");
  if (parts.length !== 2) return null;
  const t = parts[0].toLowerCase();
  const id = parseInt(parts[1], 10);
  if (!Number.isFinite(id)) return null;
  if (t === "person" || t === "organisation" || t === "appg") return { entityType: t as EntityType, entityId: id };
  return null;
}

export default function GraphExplorer() {
  const [from, setFrom] = React.useState("person:1");
  const [to, setTo] = React.useState("organisation:1");
  const [maxDepth, setMaxDepth] = React.useState(3);
  const [result, setResult] = React.useState<GraphPathResponse | null>(null);
  const [shared, setShared] = React.useState<SharedIntermediariesResponse | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [explainOpen, setExplainOpen] = React.useState(false);
  const [selectedEdge, setSelectedEdge] = React.useState<GraphPathResponse["path"]["edges"][number] | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const onSearch = async () => {
    const fromParsed = parseEntityString(from);
    const toParsed = parseEntityString(to);
    if (!fromParsed || !toParsed) {
      setError("Use the format `person:123` and `organisation:456`.");
      return;
    }
    setError(null);
    setLoading(true);
    setResult(null);
    setShared(null);

    try {
      const graphUrl = `/api/graph/path?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&maxDepth=${maxDepth}`;
      const res = await fetch(graphUrl);
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      const data = (await res.json()) as GraphPathResponse;
      setResult(data);

      const sharedUrl = `/api/analytics/shared-intermediaries?from=${encodeURIComponent(from)}&to=${encodeURIComponent(
        to,
      )}`;
      const sharedRes = await fetch(sharedUrl);
      if (sharedRes.ok) setShared((await sharedRes.json()) as SharedIntermediariesResponse);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Container className="pb-24">
      <div className="py-10">
        <h1 className="text-4xl font-serif font-bold text-foreground">Graph Explorer</h1>
        <p className="mt-3 text-sm text-muted-foreground max-w-3xl">
          Search multi-step evidence-backed connections using derived relationship edges. Output is descriptive and links back to sources.
        </p>
      </div>

      <Card className="p-5 mb-10">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
          <div className="md:col-span-2">
            <label className="text-xs text-muted-foreground">From (entity)</label>
            <input
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="mt-1 w-full rounded-xl border border-border/50 bg-background px-3 py-2 text-sm"
              placeholder="person:123"
            />
          </div>
          <div className="md:col-span-2">
            <label className="text-xs text-muted-foreground">To (entity)</label>
            <input
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="mt-1 w-full rounded-xl border border-border/50 bg-background px-3 py-2 text-sm"
              placeholder="organisation:456"
            />
          </div>
          <div>
            <label className="text-xs text-muted-foreground">Max depth</label>
            <input
              type="number"
              value={maxDepth}
              onChange={(e) => setMaxDepth(Math.max(1, parseInt(e.target.value || "3", 10)))}
              className="mt-1 w-full rounded-xl border border-border/50 bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="md:col-span-5 flex justify-end">
            <button
              onClick={onSearch}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90"
              disabled={loading}
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
              Find paths
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 mt-0.5" />
            {error}
          </div>
        )}
      </Card>

      {result && (
        <>
          <Card className="p-5 mb-10">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-foreground">Path result</div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {result.path ? `Found a path within depth ${result.maxDepth}.` : `No path found within depth ${result.maxDepth}.`}
                </div>
              </div>
              <Badge variant="neutral">v1</Badge>
            </div>

            {!result.path ? (
              <EmptyState title="No path found" description="Try changing the depth or the entity endpoints." />
            ) : (
              <div className="mt-4 space-y-4">
                <div className="text-sm font-medium text-foreground">Steps</div>
                <div className="space-y-3">
                  {result.path.edges.map((edge, idx) => {
                    const fromNode = result.path!.nodes[idx];
                    const toNode = result.path!.nodes[idx + 1];
                    const relationText = edge.label ?? edge.relationType;
                    return (
                      <div key={`${edge.recordId}-${idx}`} className="rounded-xl border border-border/50 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold">{fromNode.name}</span>
                              <ArrowRight className="w-4 h-4 text-muted-foreground" />
                              <span className="text-sm font-semibold">{toNode.name}</span>
                            </div>
                            <div className="mt-1 text-xs text-muted-foreground">
                              Edge: {edge.directness === "direct" ? "Direct" : "Inferred"} · Confidence band:{" "}
                              {edge.confidenceBand} · {edge.reviewStatus}
                            </div>
                            <div className="mt-2 text-sm font-medium">{relationText}</div>
                            <div className="mt-1 text-xs text-muted-foreground">
                              Canonical record: {edge.recordTitle}
                            </div>
                          </div>
                          <div className="shrink-0 flex flex-col items-end gap-2">
                            <button
                              onClick={() => {
                                setSelectedEdge(edge);
                                setExplainOpen(true);
                              }}
                              className="text-xs px-3 py-1 rounded-full border border-border/50 hover:bg-slate-50 bg-background"
                            >
                              Explain evidence
                            </button>
                            <Badge variant="outline" className="bg-white">
                              {edge.confidenceBand}
                            </Badge>
                          </div>
                        </div>

                        <div className="mt-2 flex flex-wrap gap-2">
                          <Badge variant="neutral">{edge.directness}</Badge>
                          <Badge variant="neutral">{edge.relationType}</Badge>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </Card>
          {shared && (
            <Card className="p-5 mb-10">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-foreground">Shared intermediaries</div>
                  <div className="mt-1 text-xs text-muted-foreground">Shared organisations (v1).</div>
                </div>
                <Badge variant="neutral">v1</Badge>
              </div>
              {!shared.intermediaries.length ? (
                <div className="mt-4 text-sm text-muted-foreground">No shared intermediaries found.</div>
              ) : (
                <ul className="mt-4 space-y-3">
                  {shared.intermediaries.slice(0, 8).map((o) => (
                    <li key={o.organisationId} className="flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <Link href={`/organisation/${o.organisationSlug}`} className="text-sm font-medium text-primary hover:underline">
                          {o.organisationName}
                        </Link>
                        <div className="mt-1 text-xs text-muted-foreground">
                          {o.donationCount} donations · {o.interestCount} interests
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-sm font-semibold text-emerald-700">{o.totalAmount}</div>
                        <Badge variant={evidenceBadgeVariant(o.evidenceBand)} className="mt-2">
                          Evidence: {o.evidenceBand}
                        </Badge>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </>
      )}

      <Dialog open={explainOpen} onOpenChange={setExplainOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Evidence explanation</DialogTitle>
          </DialogHeader>
          {selectedEdge ? (
            <>
              <div className="text-sm font-medium text-foreground">
                {selectedEdge.recordTitle}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {selectedEdge.directness === "direct" ? "Direct" : "Inferred"} · Confidence band: {selectedEdge.confidenceBand}
              </div>
              <ExplainDataPanel
                sources={[{ id: selectedEdge.sourceId, name: selectedEdge.sourceName }]}
                note={`This relationship is shown because it is backed by an ingested canonical record (${selectedEdge.recordId}) linked to a public source.`}
              />
              <div className="mt-3 text-xs text-muted-foreground">
                Note: descriptive only. Please verify in the source document.
              </div>
            </>
          ) : (
            <div className="text-sm text-muted-foreground">No edge selected.</div>
          )}
        </DialogContent>
      </Dialog>
    </Container>
  );
}

