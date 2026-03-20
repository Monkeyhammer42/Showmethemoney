import * as React from "react";
import { Container, Card, Badge, EmptyState } from "@/components/shared";
import { Link, useSearch } from "wouter";
import { Loader2, Link2, AlertCircle, Network, ExternalLink, ZoomIn, ZoomOut } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import ExplainDataPanel from "@/components/ExplainDataPanel";
import { GraphEntityPicker, type PickedEntity } from "@/components/GraphEntityPicker";
import { getRelationVisual } from "@/lib/influenceTokens";
import { formatMoney } from "@/lib/format";
import { getEntityRoute, getRecordRoute } from "@/lib/routes";
import ForceGraph2D from "react-force-graph-2d";

type EntityType = "person" | "organisation" | "appg";

type GraphPathResponse = {
  from: { entityType: EntityType; entityId: number };
  to: { entityType: EntityType; entityId: number };
  maxDepth: number;
  path: null | {
    nodes: Array<{
      entityType: EntityType;
      entityId: number;
      name: string;
      slug: string | null;
      donated?: number;
      received?: number;
      interests?: number;
      travel?: number;
    }>;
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

type EgoGraphResponse = {
  center: { entityType: EntityType; entityId: number; name: string; slug: string | null };
  nodes: Array<{
    id: string;
    entityType: EntityType;
    entityId: number;
    name: string;
    slug: string | null;
  }>;
  links: Array<{
    source: string;
    target: string;
    relationType: string;
    label: string | null;
    directness: string;
    recordId: number;
    recordTitle: string;
    recordDate: string | null;
    sourceId: number;
    sourceName: string;
  }>;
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


function toGraphParam(p: PickedEntity) {
  return `${p.entityType}:${p.id}`;
}

const NODE_COLORS: Record<EntityType, string> = {
  person: "#0ea5e9",
  organisation: "#8b5cf6",
  appg: "#f59e0b",
};

const RELATION_COLORS: Record<string, string> = {
  donated_to: "#14b8a6",
  received_donation_from: "#14b8a6",
  has_interest_in: "#6366f1",
  officer_of: "#64748b",
  director_of: "#64748b",
  supports_appg: "#8b5cf6",
  sponsored_travel_for: "#f59e0b",
  associated_with: "#94a3b8",
};

function getEdgeColor(relationType: string): string {
  return RELATION_COLORS[relationType.toLowerCase()] ?? "#94a3b8";
}

function evidenceBadgeVariant(band: "High" | "Medium" | "Low") {
  if (band === "High") return "success";
  if (band === "Medium") return "warning";
  return "neutral";
}

export default function GraphExplorer() {
  const [mode, setMode] = React.useState<"explore" | "path">("explore");
  const [explorePick, setExplorePick] = React.useState<PickedEntity | null>(null);
  const [fromPick, setFromPick] = React.useState<PickedEntity | null>(null);
  const [toPick, setToPick] = React.useState<PickedEntity | null>(null);
  const [maxDepth, setMaxDepth] = React.useState(3);
  const [graphDepth, setGraphDepth] = React.useState(2);
  const [egoData, setEgoData] = React.useState<EgoGraphResponse | null>(null);
  const [pathResult, setPathResult] = React.useState<GraphPathResponse | null>(null);
  const [shared, setShared] = React.useState<SharedIntermediariesResponse | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [selectedEdge, setSelectedEdge] = React.useState<{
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
  } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const graphRef = React.useRef<any>(null);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = React.useState({ width: 800, height: 500 });
  const searchString = useSearch();

  // Deep link from person/org profile: ?explore=person:123&label=Name&slug=slug
  React.useEffect(() => {
    const params = new URLSearchParams(searchString || "");
    const explore = params.get("explore");
    const label = params.get("label");
    const slug = params.get("slug");
    if (explore && label && slug) {
      const [type, idStr] = explore.split(":");
      const id = parseInt(idStr ?? "", 10);
      const entityType = type === "person" || type === "organisation" || type === "appg" ? type : "person";
      if (Number.isFinite(id)) {
        setExplorePick({ entityType, id, label, slug, subtitle: null });
        setMode("explore");
      }
    }
  }, [searchString]);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const { width, height } = entries[0]?.contentRect ?? { width: 800, height: 500 };
      setDimensions({ width: Math.max(300, width), height: Math.max(400, height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const loadEgoGraph = React.useCallback(async () => {
    if (!explorePick) return;
    setError(null);
    setLoading(true);
    setEgoData(null);
    try {
      const res = await fetch(
        `/api/graph/ego?entity=${encodeURIComponent(toGraphParam(explorePick))}&depth=${graphDepth}&limit=100`
      );
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      const data = (await res.json()) as EgoGraphResponse;
      setEgoData(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }, [explorePick, graphDepth]);

  // Auto-load when explorePick is set (from URL or picker)
  React.useEffect(() => {
    if (explorePick && mode === "explore") {
      loadEgoGraph();
    }
  }, [explorePick, mode, loadEgoGraph]);

  const loadPath = React.useCallback(async () => {
    if (!fromPick || !toPick) return;
    setError(null);
    setLoading(true);
    setPathResult(null);
    setShared(null);
    try {
      const fromStr = toGraphParam(fromPick);
      const toStr = toGraphParam(toPick);
      const [pathRes, sharedRes] = await Promise.all([
        fetch(`/api/graph/path?from=${encodeURIComponent(fromStr)}&to=${encodeURIComponent(toStr)}&maxDepth=${maxDepth}`),
        fetch(`/api/analytics/shared-intermediaries?from=${encodeURIComponent(fromStr)}&to=${encodeURIComponent(toStr)}`),
      ]);
      if (!pathRes.ok) throw new Error(await pathRes.text().catch(() => pathRes.statusText));
      const pathData = (await pathRes.json()) as GraphPathResponse;
      setPathResult(pathData);
      if (sharedRes.ok) setShared((await sharedRes.json()) as SharedIntermediariesResponse);

      if (pathData.path) {
        const nodes = pathData.path.nodes.map((n) => ({
          id: `${n.entityType}:${n.entityId}`,
          entityType: n.entityType,
          entityId: n.entityId,
          name: n.name,
          slug: n.slug,
          donated: n.donated ?? 0,
          received: n.received ?? 0,
          interests: n.interests ?? 0,
          travel: n.travel ?? 0,
        }));
        const links = pathData.path.edges.map((e) => ({
          source: `${e.from.entityType}:${e.from.entityId}`,
          target: `${e.to.entityType}:${e.to.entityId}`,
          relationType: e.relationType,
          label: e.label,
          directness: e.directness,
          recordId: e.recordId,
          recordTitle: e.recordTitle,
          recordDate: e.recordDate,
          sourceId: e.sourceId,
          sourceName: e.sourceName,
          amount: (e as { amount?: string | null }).amount ?? null,
        }));
        setEgoData({
          center: pathData.path.nodes[0],
          nodes,
          links,
        });
      } else {
        setEgoData(null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }, [fromPick, toPick, maxDepth]);

  const graphData = React.useMemo(() => {
    if (!egoData) return { nodes: [], links: [] };
    return {
      nodes: egoData.nodes.map((n) => ({ ...n })),
      links: egoData.links.map((l) => ({ ...l })),
    };
  }, [egoData]);

  const totalByLink = React.useCallback((l: { amount?: string | null }) => {
    const amt = l.amount ? parseFloat(String(l.amount).replace(/[^0-9.-]/g, "")) : 0;
    return Number.isFinite(amt) ? amt : 0;
  }, []);

  const handleZoomIn = () => graphRef.current?.zoom(graphRef.current.zoom() * 1.2, 400);
  const handleZoomOut = () => graphRef.current?.zoom(graphRef.current.zoom() / 1.2, 400);
  const handleCenter = () => graphRef.current?.centerAt(0, 0, 1000);

  const maxSharedAmount = React.useMemo(() => {
    if (!shared?.intermediaries?.length) return 1;
    const nums = shared.intermediaries.map((o) => {
      const n = parseFloat(String(o.totalAmount).replace(/[^0-9.]/g, ""));
      return Number.isFinite(n) ? n : 0;
    });
    return Math.max(...nums, 1);
  }, [shared]);

  return (
    <div className="min-h-screen flex flex-col min-w-0">
      <div className="shrink-0 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 overflow-x-auto">
        <Container className="py-6">
          <h1 className="text-3xl md:text-4xl font-serif font-bold text-foreground">Graph Explorer</h1>
          <p className="mt-2 text-sm text-muted-foreground max-w-3xl">
            Explore connections between people, organisations, and APPGs. Each link is backed by a canonical record.
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground">Presets:</span>
            <button
              type="button"
              onClick={() => setMode("explore")}
              className="text-xs px-2 py-1 rounded-lg border border-border hover:bg-muted/60"
            >
              Explore MP network
            </button>
            <button
              type="button"
              onClick={() => setMode("path")}
              className="text-xs px-2 py-1 rounded-lg border border-border hover:bg-muted/60"
            >
              Person → donor org
            </button>
            <button
              type="button"
              onClick={() => setMode("path")}
              className="text-xs px-2 py-1 rounded-lg border border-border hover:bg-muted/60"
            >
              Shared intermediaries
            </button>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setMode("explore")}
              className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
                mode === "explore"
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted/60 text-muted-foreground hover:bg-muted"
              }`}
            >
              <Network className="w-4 h-4 inline mr-2" />
              Explore network
            </button>
            <button
              type="button"
              onClick={() => setMode("path")}
              className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
                mode === "path"
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted/60 text-muted-foreground hover:bg-muted"
              }`}
            >
              <Link2 className="w-4 h-4 inline mr-2" />
              Find path
            </button>
          </div>

          <Card className="mt-4 p-4 border-border/80 overflow-visible">
            {mode === "explore" ? (
              <div className="flex flex-wrap items-end gap-4 min-w-0">
                <div className="flex-1 min-w-0 sm:min-w-[200px]">
                  <GraphEntityPicker
                    label="Start from"
                    value={explorePick}
                    onChange={setExplorePick}
                    placeholder="Search person, organisation, or APPG…"
                  />
                </div>
                <div className="w-24">
                  <label className="text-xs font-medium text-muted-foreground">Depth</label>
                  <input
                    type="number"
                    min={1}
                    max={3}
                    value={graphDepth}
                    onChange={(e) => setGraphDepth(Math.min(3, Math.max(1, parseInt(e.target.value || "2", 10))))}
                    className="mt-1 w-full rounded-lg border border-border px-2 py-2 text-sm"
                  />
                </div>
                <button
                  type="button"
                  onClick={loadEgoGraph}
                  disabled={!explorePick || loading}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                  {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Network className="w-4 h-4" />}
                  Explore
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <GraphEntityPicker label="From" value={fromPick} onChange={setFromPick} placeholder="Search…" />
                <GraphEntityPicker label="To" value={toPick} onChange={setToPick} placeholder="Search…" />
                <div className="md:col-span-2 flex flex-wrap items-end gap-4">
                  <div className="w-24">
                    <label className="text-xs font-medium text-muted-foreground">Max depth</label>
                    <input
                      type="number"
                      min={1}
                      max={8}
                      value={maxDepth}
                      onChange={(e) => setMaxDepth(Math.min(8, Math.max(1, parseInt(e.target.value || "3", 10))))}
                      className="mt-1 w-full rounded-lg border border-border px-2 py-2 text-sm"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={loadPath}
                    disabled={!fromPick || !toPick || loading}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                  >
                    {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
                    Find path
                  </button>
                </div>
              </div>
            )}

            {error && (
              <div className="mt-4 rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/30 p-3 text-sm text-red-800 dark:text-red-100 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                {error}
              </div>
            )}
          </Card>

          <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full" style={{ backgroundColor: NODE_COLORS.person }} /> Person
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full" style={{ backgroundColor: NODE_COLORS.organisation }} /> Organisation
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full" style={{ backgroundColor: NODE_COLORS.appg }} /> APPG
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full" style={{ backgroundColor: "#0d9488" }} /> Donated
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full" style={{ backgroundColor: "#14b8a6" }} /> Received
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full" style={{ backgroundColor: "#6366f1" }} /> Interests
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full" style={{ backgroundColor: "#f59e0b" }} /> Travel
            </span>
            <span className="text-muted-foreground/70">· Node pie = Donated / Received / Interests / Travel</span>
          </div>
        </Container>
      </div>

      <div ref={containerRef} className="flex-1 min-h-[50vh] sm:min-h-[60vh] relative bg-slate-50 dark:bg-slate-950/50 min-w-0 overflow-hidden">
        {!egoData && !loading && !(pathResult && !pathResult.path) && (
          <div className="absolute inset-0 flex items-center justify-center">
            <EmptyState
              title="No graph loaded"
              description={
                mode === "explore"
                  ? "Pick an entity and click Explore to see its network."
                  : "Pick two entities and click Find path to trace connections."
              }
            />
          </div>
        )}

        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-background/50 z-10">
            <Loader2 className="w-12 h-12 animate-spin text-primary" />
          </div>
        )}

        {egoData && graphData.nodes.length > 0 && (
          <>
            <div className="absolute top-4 right-4 z-20 flex flex-col gap-2">
              <button
                type="button"
                onClick={handleZoomIn}
                className="p-2 rounded-lg bg-white dark:bg-slate-800 border border-border shadow-sm hover:bg-muted"
                aria-label="Zoom in"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleZoomOut}
                className="p-2 rounded-lg bg-white dark:bg-slate-800 border border-border shadow-sm hover:bg-muted"
                aria-label="Zoom out"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleCenter}
                className="p-2 rounded-lg bg-white dark:bg-slate-800 border border-border shadow-sm hover:bg-muted text-xs"
              >
                Center
              </button>
            </div>

            <ForceGraph2D
              ref={graphRef}
              graphData={graphData}
              width={dimensions.width}
              height={dimensions.height}
              nodeLabel={(n: any) => n.name ?? n.id}
              nodeColor={(n: any) => NODE_COLORS[n.entityType] ?? "#94a3b8"}
              nodeVal={(n: any) => 12 + (n.id === egoData?.center?.entityType + ":" + egoData?.center?.entityId ? 8 : 0)}
              nodeCanvasObject={(node: any, ctx, globalScale) => {
                const label = node.name ?? node.id;
                const fontSize = 12 / globalScale;
                ctx.font = `${fontSize}px Sans-Serif`;

                const donated = node.donated ?? 0;
                const received = node.received ?? 0;
                const interests = node.interests ?? 0;
                const travel = node.travel ?? 0;
                const total = donated + received + interests + travel;
                const hasPie = total > 0;

                const r = hasPie ? 14 : 10;
                const x = node.x ?? 0;
                const y = node.y ?? 0;

                ctx.beginPath();
                ctx.arc(x, y, r + 2, 0, 2 * Math.PI);
                ctx.fillStyle = "rgba(255,255,255,0.9)";
                ctx.fill();
                ctx.strokeStyle = NODE_COLORS[node.entityType] ?? "#94a3b8";
                ctx.lineWidth = 2;
                ctx.stroke();

                if (hasPie) {
                  let start = -Math.PI / 2;
                  if (donated > 0) {
                    const slice = (donated / total) * 2 * Math.PI;
                    ctx.fillStyle = "#0d9488";
                    ctx.beginPath();
                    ctx.moveTo(x, y);
                    ctx.arc(x, y, r, start, start + slice);
                    ctx.closePath();
                    ctx.fill();
                    start += slice;
                  }
                  if (received > 0) {
                    const slice = (received / total) * 2 * Math.PI;
                    ctx.fillStyle = "#14b8a6";
                    ctx.beginPath();
                    ctx.moveTo(x, y);
                    ctx.arc(x, y, r, start, start + slice);
                    ctx.closePath();
                    ctx.fill();
                    start += slice;
                  }
                  if (interests > 0) {
                    const slice = (interests / total) * 2 * Math.PI;
                    ctx.fillStyle = "#6366f1";
                    ctx.beginPath();
                    ctx.moveTo(x, y);
                    ctx.arc(x, y, r, start, start + slice);
                    ctx.closePath();
                    ctx.fill();
                    start += slice;
                  }
                  if (travel > 0) {
                    ctx.fillStyle = "#f59e0b";
                    ctx.beginPath();
                    ctx.moveTo(x, y);
                    ctx.arc(x, y, r, start, start + (travel / total) * 2 * Math.PI);
                    ctx.closePath();
                    ctx.fill();
                  }
                } else {
                  ctx.fillStyle = NODE_COLORS[node.entityType] ?? "#94a3b8";
                  ctx.beginPath();
                  ctx.arc(x, y, r, 0, 2 * Math.PI);
                  ctx.fill();
                }

                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.fillStyle = "rgba(0,0,0,0.8)";
                const shortLabel = label.length > 12 ? label.slice(0, 10) + "…" : label;
                ctx.fillText(shortLabel, x, y + r + fontSize + 2);
              }}
              linkColor={(l: any) => getEdgeColor(l.relationType)}
              linkWidth={(l: any) => {
                const amt = totalByLink(l);
                if (amt <= 0) return 1.5;
                const w = Math.min(6, 1.5 + Math.log10(amt + 1) * 1.2);
                return w;
              }}
              linkLabel={(l: any) => {
                const amt = l.amount != null ? String(l.amount) : null;
                const rt = (l.relationType ?? "").toLowerCase();
                const dir =
                  rt === "donated_to"
                    ? "Donated"
                    : rt === "received_donation_from"
                      ? "Received"
                      : rt === "sponsored_travel_for"
                        ? "Travel"
                        : "";
                const label = l.label ?? "";
                const parts = [dir, label, amt ? formatMoney(amt) : null].filter(Boolean);
                return parts.length ? parts.join(" · ") : null;
              }}
              linkDirectionalArrowLength={4}
              linkDirectionalArrowRelPos={1}
              onNodeDragEnd={(node: any) => {
                node.fx = node.x;
                node.fy = node.y;
              }}
              onNodeClick={(n: any) => {
                if (n.slug) window.open(getEntityRoute(n.entityType, n.slug), "_blank");
              }}
              onLinkClick={(l: any) => {
                setSelectedEdge({
                  relationType: l.relationType,
                  label: l.label,
                  directness: l.directness,
                  confidenceBand: "medium",
                  reviewStatus: "human_checked",
                  recordId: l.recordId,
                  recordTitle: l.recordTitle,
                  recordDate: l.recordDate,
                  sourceId: l.sourceId,
                  sourceName: l.sourceName,
                });
                setSheetOpen(true);
              }}
              cooldownTicks={100}
              d3AlphaDecay={0.02}
              d3VelocityDecay={0.3}
            />
          </>
        )}

        {pathResult && !pathResult.path && !loading && egoData === null && (
          <div className="absolute inset-0 flex items-center justify-center">
            <EmptyState
              title="No path found"
              description={`No connection within depth ${maxDepth}. Try increasing depth or another pair.`}
            />
          </div>
        )}
      </div>

      {pathResult?.path && pathResult.path.nodes.length > 0 && (
        <div className="shrink-0 border-t border-border bg-background">
          <Container className="py-6">
            <h2 className="text-lg font-semibold mb-2">Path (stepper view)</h2>
            <div className="flex flex-wrap items-center gap-2 overflow-x-auto py-2">
              {pathResult.path.nodes.map((n, i) => (
                <React.Fragment key={`${n.entityType}-${n.entityId}`}>
                  {i > 0 && (
                    <span className="text-muted-foreground text-sm">→</span>
                  )}
                  <a
                    href={n.slug ? getEntityRoute(n.entityType, n.slug) : "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-2 rounded-lg border border-border bg-card hover:border-primary/40 hover:bg-primary/5 text-sm font-medium"
                  >
                    {n.name}
                  </a>
                </React.Fragment>
              ))}
            </div>
          </Container>
        </div>
      )}

      {pathResult && shared?.intermediaries?.length && (
        <div className="shrink-0 border-t border-border bg-background">
          <Container className="py-6">
            <h2 className="text-lg font-semibold">Shared intermediaries</h2>
            <p className="text-sm text-muted-foreground mb-4">
              Organisations connecting both people via donations or interests.
            </p>
            <div className="grid gap-3 md:grid-cols-2">
              {shared.intermediaries.slice(0, 6).map((o) => {
                const amt = parseFloat(String(o.totalAmount).replace(/[^0-9.]/g, "")) || 0;
                const pct = Math.round((amt / maxSharedAmount) * 100);
                return (
                  <Link key={o.organisationId} href={`/organisation/${o.organisationSlug}`}>
                    <Card className="p-4 hover:border-primary/40 transition-colors cursor-pointer">
                      <div className="flex justify-between items-start">
                        <div>
                          <div className="font-semibold">{o.organisationName}</div>
                          <div className="text-xs text-muted-foreground mt-1">
                            {o.donationCount} donations · {o.interestCount} interests
                          </div>
                        </div>
                        <Badge variant={evidenceBadgeVariant(o.evidenceBand)}>{o.evidenceBand}</Badge>
                      </div>
                      <div className="mt-2 h-1.5 bg-muted rounded-full overflow-hidden">
                        <div
                          className="h-full bg-teal-500 rounded-full transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </Card>
                  </Link>
                );
              })}
            </div>
          </Container>
        </div>
      )}

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent className="w-full sm:max-w-md overflow-y-auto">
          <SheetHeader>
            <SheetTitle>Evidence for this link</SheetTitle>
            <SheetDescription>Open the record to verify the source.</SheetDescription>
          </SheetHeader>
          {selectedEdge && (
            <div className="mt-6 space-y-4">
              {(() => {
                const v = getRelationVisual(selectedEdge.relationType);
                return (
                  <div className={`rounded-xl border p-4 ${v.chipClass}`}>
                    <div className="text-xs font-semibold uppercase opacity-80">{v.friendlyLabel}</div>
                    {selectedEdge.label && <div className="mt-1 text-sm font-medium">{selectedEdge.label}</div>}
                  </div>
                );
              })()}
              <div>
                <div className="text-sm font-semibold">{selectedEdge.recordTitle}</div>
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
                Open record <ExternalLink className="w-3.5 h-3.5" />
              </Link>
              <ExplainDataPanel
                sources={[{ id: selectedEdge.sourceId, name: selectedEdge.sourceName }]}
                note={`Relationship from record #${selectedEdge.recordId}.`}
              />
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
