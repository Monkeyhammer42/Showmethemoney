import * as React from "react";
import { Container, Card, Badge, EmptyState } from "@/components/shared";
import { Link } from "wouter";
import { Loader2, Link2, AlertCircle, ChevronRight, ExternalLink } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import ExplainDataPanel from "@/components/ExplainDataPanel";
import { GraphEntityPicker, type PickedEntity } from "@/components/GraphEntityPicker";
import {
  getRelationVisual,
  edgeLineStyle,
  reviewStatusShort,
  confidenceShort,
} from "@/lib/influenceTokens";
import { getEntityRoute, getRecordRoute } from "@/lib/routes";

type EntityType = "person" | "organisation" | "appg";

type GraphPathResponse = {
  from: { entityType: EntityType; entityId: number };
  to: { entityType: EntityType; entityId: number };
  maxDepth: number;
  path: null | {
    nodes: Array<{ entityType: EntityType; entityId: number; name: string; slug: string | null }>;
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

function entityHref(node: { entityType: EntityType; slug: string | null; name: string }) {
  if (node.slug) return getEntityRoute(node.entityType, node.slug);
  return `/search?q=${encodeURIComponent(node.name)}`;
}

function toGraphParam(p: PickedEntity) {
  return `${p.entityType}:${p.id}`;
}

function NodeStepCard({
  node,
}: {
  node: { entityType: EntityType; entityId: number; name: string; slug: string | null };
}) {
  return (
    <Link
      href={entityHref(node)}
      className="group block shrink-0 w-[150px] sm:w-[170px] rounded-2xl border-2 border-border/70 bg-card px-3 py-3 text-center shadow-sm hover:border-primary/40 hover:shadow-md transition-all snap-center"
    >
      <div className="text-[9px] uppercase tracking-wider text-muted-foreground mb-1">{node.entityType}</div>
      <div className="text-sm font-semibold leading-tight group-hover:text-primary line-clamp-4">{node.name}</div>
    </Link>
  );
}

function PathStepper({
  path,
  onEdgeClick,
}: {
  path: NonNullable<GraphPathResponse["path"]>;
  onEdgeClick: (e: GraphPathResponse["path"]["edges"][number]) => void;
}) {
  const first = path.nodes[0];
  return (
    <div
      className="flex flex-row flex-nowrap md:flex-wrap items-center justify-start md:justify-center gap-3 md:gap-2 py-6 overflow-x-auto pb-2 -mx-2 px-2 scroll-smooth"
      style={{ scrollSnapType: "x proximity" }}
    >
      <NodeStepCard node={first} />
      {path.edges.map((edge, i) => {
        const next = path.nodes[i + 1];
        const v = getRelationVisual(edge.relationType);
        const dashed = edgeLineStyle(edge.directness) === "dashed";
        return (
          <React.Fragment key={`${edge.recordId}-${i}`}>
            <div className="flex items-center gap-2 shrink-0">
              <ChevronRight className="w-5 h-5 text-muted-foreground hidden md:block shrink-0" />
              <button
                type="button"
                onClick={() => onEdgeClick(edge)}
                className={`rounded-xl border-2 px-3 py-2.5 text-center min-w-[120px] max-w-[180px] shadow-sm hover:opacity-95 transition-opacity ${v.chipClass}`}
              >
                <div className="text-[9px] font-bold uppercase tracking-wide opacity-85">{v.friendlyLabel}</div>
                {edge.label && (
                  <div className="text-[11px] mt-1 line-clamp-2 opacity-90">{edge.label}</div>
                )}
                <div
                  className={`mt-2 h-1.5 rounded-full mx-auto max-w-[72px] ${dashed ? "bg-transparent border-t-2 border-dashed border-current opacity-60" : v.lineClass}`}
                  title={dashed ? "Inferred link" : "Direct link"}
                />
                <div className="text-[10px] mt-1.5 text-muted-foreground">Evidence →</div>
              </button>
            </div>
            <NodeStepCard node={next} />
          </React.Fragment>
        );
      })}
    </div>
  );
}

export default function GraphExplorer() {
  const [fromPick, setFromPick] = React.useState<PickedEntity | null>(null);
  const [toPick, setToPick] = React.useState<PickedEntity | null>(null);
  const [maxDepth, setMaxDepth] = React.useState(3);
  const [result, setResult] = React.useState<GraphPathResponse | null>(null);
  const [shared, setShared] = React.useState<SharedIntermediariesResponse | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [selectedEdge, setSelectedEdge] = React.useState<GraphPathResponse["path"]["edges"][number] | null>(
    null,
  );
  const [error, setError] = React.useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = React.useState(false);
  const [advFrom, setAdvFrom] = React.useState("");
  const [advTo, setAdvTo] = React.useState("");

  const onSearch = async () => {
    let fromStr: string | null = null;
    let toStr: string | null = null;
    if (fromPick && toPick) {
      fromStr = toGraphParam(fromPick);
      toStr = toGraphParam(toPick);
    } else if (showAdvanced && advFrom.trim() && advTo.trim()) {
      fromStr = advFrom.trim();
      toStr = advTo.trim();
    }
    if (!fromStr || !toStr) {
      setError("Choose both endpoints (search) or enter raw entity ids in Advanced.");
      return;
    }
    setError(null);
    setLoading(true);
    setResult(null);
    setShared(null);

    try {
      const graphUrl = `/api/graph/path?from=${encodeURIComponent(fromStr)}&to=${encodeURIComponent(toStr)}&maxDepth=${maxDepth}`;
      const res = await fetch(graphUrl);
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      const data = (await res.json()) as GraphPathResponse;
      setResult(data);

      const sharedUrl = `/api/analytics/shared-intermediaries?from=${encodeURIComponent(fromStr)}&to=${encodeURIComponent(toStr)}`;
      const sharedRes = await fetch(sharedUrl);
      if (sharedRes.ok) setShared((await sharedRes.json()) as SharedIntermediariesResponse);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  };

  const maxSharedAmount = React.useMemo(() => {
    if (!shared?.intermediaries.length) return 1;
    const nums = shared.intermediaries.map((o) => {
      const n = parseFloat(String(o.totalAmount).replace(/[^0-9.]/g, ""));
      return Number.isFinite(n) ? n : 0;
    });
    return Math.max(...nums, 1);
  }, [shared]);

  return (
    <Container className="pb-24">
      <div className="py-10">
        <h1 className="text-4xl font-serif font-bold text-foreground">Graph Explorer</h1>
        <p className="mt-3 text-sm text-muted-foreground max-w-3xl leading-relaxed">
          Trace evidence-backed connections between people, organisations, and APPGs. Each step links to the
          underlying record and source. Line colours show the <strong>type</strong> of relationship; dashed lines
          mean inferred rather than directly declared.
        </p>
      </div>

      <Card className="p-5 mb-8 border-border/80 shadow-sm">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <GraphEntityPicker
            label="From"
            value={fromPick}
            onChange={setFromPick}
            placeholder="Search person, organisation, or APPG…"
          />
          <GraphEntityPicker
            label="To"
            value={toPick}
            onChange={setToPick}
            placeholder="Search person, organisation, or APPG…"
          />
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-4">
          <div className="min-w-[100px]">
            <label className="text-xs font-medium text-muted-foreground">Max depth</label>
            <input
              type="number"
              min={1}
              max={8}
              value={maxDepth}
              onChange={(e) => setMaxDepth(Math.min(8, Math.max(1, parseInt(e.target.value || "3", 10))))}
              className="mt-1 w-full rounded-xl border border-border/60 bg-background px-3 py-2 text-sm"
            />
          </div>
          <button
            type="button"
            onClick={onSearch}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm"
            disabled={loading}
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
            Find path
          </button>
        </div>

        <button
          type="button"
          className="mt-4 text-xs text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
          onClick={() => setShowAdvanced((s) => !s)}
        >
          {showAdvanced ? "Hide" : "Advanced"}: raw <code className="text-[11px]">person:123</code> format
        </button>
        {showAdvanced && (
          <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3 p-3 rounded-xl bg-muted/40 border border-border/50">
            <div>
              <label className="text-xs text-muted-foreground">From</label>
              <input
                value={advFrom}
                onChange={(e) => setAdvFrom(e.target.value)}
                className="mt-1 w-full rounded-lg border border-border/50 bg-background px-2 py-1.5 text-sm font-mono"
                placeholder="person:1"
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">To</label>
              <input
                value={advTo}
                onChange={(e) => setAdvTo(e.target.value)}
                className="mt-1 w-full rounded-lg border border-border/50 bg-background px-2 py-1.5 text-sm font-mono"
                placeholder="organisation:2"
              />
            </div>
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/30 dark:border-red-900 p-3 text-sm text-red-900 dark:text-red-100 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            {error}
          </div>
        )}
      </Card>

      {/* Legend */}
      <Card className="p-4 mb-8 bg-muted/20 border-dashed">
        <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Key</div>
        <div className="flex flex-wrap gap-3 text-xs">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-8 h-1 rounded-full bg-teal-500" /> Donations / money
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-8 h-1 rounded-full bg-indigo-500" /> Interests
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-8 h-1 rounded-full bg-violet-500" /> APPG
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-8 h-1 rounded-full bg-amber-500" /> Travel
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-8 h-0.5 border-t-2 border-dashed border-slate-500 w-8" /> Inferred
          </span>
        </div>
      </Card>

      {result && (
        <>
          <Card className="p-6 mb-10 shadow-sm overflow-hidden">
            <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
              <div>
                <h2 className="text-lg font-semibold text-foreground">Connection path</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {result.path
                    ? `${result.path.nodes.length} steps · within depth ${result.maxDepth}`
                    : `No single path found within depth ${result.maxDepth}.`}
                </p>
              </div>
            </div>

            {!result.path ? (
              <EmptyState
                title="No path found"
                description="Try another pair, increase max depth, or check that both entities have linked records in the graph."
              />
            ) : (
              <>
                {/* Horizontal stepper — scroll on mobile */}
                <PathStepper path={result.path} onEdgeClick={(e) => { setSelectedEdge(e); setSheetOpen(true); }} />

                {/* Step list (detail) */}
                <div className="mt-8 pt-6 border-t border-border/60">
                  <h3 className="text-sm font-semibold text-foreground mb-3">Step details</h3>
                  <ul className="space-y-3">
                    {result.path.edges.map((edge, idx) => {
                      const fromN = result.path!.nodes[idx];
                      const toN = result.path!.nodes[idx + 1];
                      const v = getRelationVisual(edge.relationType);
                      return (
                        <li
                          key={`${edge.recordId}-${idx}`}
                          className="rounded-xl border border-border/50 bg-muted/20 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="text-sm">
                              <span className="font-medium">{fromN.name}</span>
                              <span className="text-muted-foreground mx-2">→</span>
                              <span className="font-medium">{toN.name}</span>
                            </div>
                            <div className="mt-1 flex flex-wrap gap-2">
                              <Badge variant="outline" className={v.chipClass}>
                                {v.friendlyLabel}
                              </Badge>
                              <Badge variant="neutral">{confidenceShort(edge.confidenceBand)}</Badge>
                              <Badge variant="neutral">{reviewStatusShort(edge.reviewStatus)}</Badge>
                            </div>
                          </div>
                          <button
                            type="button"
                            className="text-sm font-medium text-primary hover:underline shrink-0"
                            onClick={() => {
                              setSelectedEdge(edge);
                              setSheetOpen(true);
                            }}
                          >
                            Evidence
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </>
            )}
          </Card>

          {shared && shared.intermediaries.length > 0 && (
            <Card className="p-6 mb-10 shadow-sm">
              <h2 className="text-lg font-semibold text-foreground">Shared intermediaries</h2>
              <p className="mt-1 text-sm text-muted-foreground mb-6">
                Organisations that connect both sides via donations or interests (relative scale below).
              </p>
              <ul className="space-y-4">
                {shared.intermediaries.slice(0, 10).map((o) => {
                  const amt = parseFloat(String(o.totalAmount).replace(/[^0-9.]/g, "")) || 0;
                  const pct = Math.round((amt / maxSharedAmount) * 100);
                  return (
                    <li key={o.organisationId} className="rounded-xl border border-border/50 overflow-hidden">
                      <div className="flex items-start justify-between gap-4 p-4">
                        <div className="min-w-0">
                          <Link
                            href={`/organisation/${o.organisationSlug}`}
                            className="text-sm font-semibold text-primary hover:underline"
                          >
                            {o.organisationName}
                          </Link>
                          <div className="mt-1 text-xs text-muted-foreground">
                            {o.donationCount} donations · {o.interestCount} interests
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="text-sm font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                            {o.totalAmount}
                          </div>
                          <Badge variant={evidenceBadgeVariant(o.evidenceBand)} className="mt-1">
                            {o.evidenceBand}
                          </Badge>
                        </div>
                      </div>
                      <div className="h-2 bg-muted/60">
                        <div
                          className="h-full bg-teal-500/80 dark:bg-teal-600/80 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </>
      )}

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent className="w-full sm:max-w-md overflow-y-auto">
          <SheetHeader>
            <SheetTitle>Evidence for this link</SheetTitle>
            <SheetDescription>
              Descriptive only — open the record and source to verify.
            </SheetDescription>
          </SheetHeader>
          {selectedEdge && (
            <div className="mt-6 space-y-4">
              {(() => {
                const v = getRelationVisual(selectedEdge.relationType);
                return (
                  <div className={`rounded-xl border p-4 ${v.chipClass}`}>
                    <div className="text-xs font-semibold uppercase opacity-80">{v.friendlyLabel}</div>
                    {selectedEdge.label && (
                      <div className="mt-1 text-sm font-medium">{selectedEdge.label}</div>
                    )}
                    <div className="mt-2 text-xs text-muted-foreground">
                      {edgeLineStyle(selectedEdge.directness) === "direct" ? "Direct" : "Inferred"} ·{" "}
                      {confidenceShort(selectedEdge.confidenceBand)} ·{" "}
                      {reviewStatusShort(selectedEdge.reviewStatus)}
                    </div>
                  </div>
                );
              })()}
              <div>
                <div className="text-sm font-semibold text-foreground">{selectedEdge.recordTitle}</div>
                {selectedEdge.recordDate && (
                  <div className="text-xs text-muted-foreground mt-1">
                    {new Date(selectedEdge.recordDate).toLocaleDateString()}
                  </div>
                )}
              </div>
              <Link
                href={getRecordRoute(selectedEdge.recordId)}
                className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
              >
                Open canonical record <ExternalLink className="w-3.5 h-3.5" />
              </Link>
              <ExplainDataPanel
                sources={[{ id: selectedEdge.sourceId, name: selectedEdge.sourceName }]}
                note={`Relationship derived from ingested record #${selectedEdge.recordId} linked to the source above.`}
              />
            </div>
          )}
        </SheetContent>
      </Sheet>
    </Container>
  );
}
