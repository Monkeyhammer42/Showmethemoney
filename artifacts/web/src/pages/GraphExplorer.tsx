import * as React from "react";
import { Container, Card, Badge, EmptyState } from "@/components/shared";
import { Link, useSearch, useLocation } from "wouter";
import { Loader2, Link2, AlertCircle, Network, Copy, Download, LayoutGrid } from "lucide-react";
import { GraphEvidenceSheet, type SelectedGraphEdge } from "@/components/GraphEvidenceSheet";
import { GraphEntityPicker, type PickedEntity } from "@/components/GraphEntityPicker";
import { getEntityRoute } from "@/lib/routes";
import { ConnectionGraph } from "@/components/ConnectionGraph";
import { GraphExplorerCardTree } from "@/components/GraphExplorerCardTree";
import { getExploreQueue, shiftNextExplore } from "@/lib/graphExploreQueue";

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
    amount?: string | null;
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

const DATE_PRESETS: { value: string; label: string; dateFrom?: string; dateTo?: string }[] = [
  { value: "", label: "All dates" },
  { value: "before-2020", label: "Before 2020", dateTo: "2019-12-31" },
  { value: "2020-2024", label: "2020–2024", dateFrom: "2020-01-01", dateTo: "2024-12-31" },
  { value: "2024-present", label: "2024–present", dateFrom: "2024-01-01" },
];

function evidenceBadgeVariant(band: "High" | "Medium" | "Low") {
  if (band === "High") return "success";
  if (band === "Medium") return "warning";
  return "neutral";
}

export default function GraphExplorer() {
  const [viewLayout, setViewLayout] = React.useState<"graph" | "cards">("graph");
  const [mode, setMode] = React.useState<"explore" | "path">("explore");
  const [explorePick, setExplorePick] = React.useState<PickedEntity | null>(null);
  const [fromPick, setFromPick] = React.useState<PickedEntity | null>(null);
  const [toPick, setToPick] = React.useState<PickedEntity | null>(null);
  const [maxDepth, setMaxDepth] = React.useState(5);
  const [graphDepth, setGraphDepth] = React.useState(5);
  /** Max nodes from API (server caps at 2000). */
  const [egoLimit, setEgoLimit] = React.useState(500);
  const [egoData, setEgoData] = React.useState<EgoGraphResponse | null>(null);
  const [pathResult, setPathResult] = React.useState<GraphPathResponse | null>(null);
  const [shared, setShared] = React.useState<SharedIntermediariesResponse | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [selectedEdge, setSelectedEdge] = React.useState<SelectedGraphEdge | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [hiddenNodeIds, setHiddenNodeIds] = React.useState<Set<string>>(new Set());
  const [pinnedNodeIds, setPinnedNodeIds] = React.useState<Set<string>>(new Set());
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = React.useState({ width: 800, height: 500 });
  const searchString = useSearch();
  const [datePreset, setDatePreset] = React.useState("");
  const dateFrom = DATE_PRESETS.find((p) => p.value === datePreset)?.dateFrom;
  const dateTo = DATE_PRESETS.find((p) => p.value === datePreset)?.dateTo;
  const [, setLocation] = useLocation();
  const [graphResetNonce, setGraphResetNonce] = React.useState(0);
  const [queueRemaining, setQueueRemaining] = React.useState(0);

  React.useEffect(() => {
    setQueueRemaining(getExploreQueue().length);
  }, [searchString, egoData]);

  // Reset hide/pin when graph data changes
  React.useEffect(() => {
    setHiddenNodeIds(new Set());
    setPinnedNodeIds(new Set());
  }, [egoData]);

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

  // Deep link from URL: ?explore=person:123&label=Name&slug=slug or ?from=person:1&to=org:5
  React.useEffect(() => {
    const params = new URLSearchParams(searchString || "");
    const exploreRaw = params.get("explore") ?? params.get("entity");
    const explore = exploreRaw;
    const label = params.get("label");
    const slug = params.get("slug");
    const limitParam = params.get("limit");
    const from = params.get("from");
    const to = params.get("to");
    const depth = params.get("depth");
    const maxDepthParam = params.get("maxDepth");
    const datePresetParam = params.get("datePreset");
    const dateFromParam = params.get("dateFrom");
    const dateToParam = params.get("dateTo");
    if (datePresetParam) setDatePreset(datePresetParam);
    if (dateFromParam || dateToParam) {
      const preset = DATE_PRESETS.find(
        (p) => (p.dateFrom ?? null) === (dateFromParam || null) && (p.dateTo ?? null) === (dateToParam || null)
      );
      if (preset) setDatePreset(preset.value);
    }
    if (depth && Number.isFinite(parseInt(depth, 10))) setGraphDepth(Math.min(8, Math.max(1, parseInt(depth, 10))));
    if (maxDepthParam && Number.isFinite(parseInt(maxDepthParam, 10))) setMaxDepth(Math.min(10, Math.max(1, parseInt(maxDepthParam, 10))));
    if (limitParam && Number.isFinite(parseInt(limitParam, 10))) {
      setEgoLimit(Math.min(2000, Math.max(50, parseInt(limitParam, 10))));
    }
    if (explore) {
      const [type, idStr] = explore.split(":");
      const id = parseInt(idStr ?? "", 10);
      const entityType = type === "person" || type === "organisation" || type === "appg" ? type : "person";
      if (Number.isFinite(id)) {
        setExplorePick({
          entityType,
          id,
          label: label?.trim() || `${entityType}:${id}`,
          slug: slug?.trim() ?? "",
          subtitle: null,
        });
        setMode("explore");
      }
    } else if (from && to) {
      const parseRef = (s: string) => {
        const [t, idStr] = s.split(":");
        const id = parseInt(idStr ?? "", 10);
        const entityType = (t === "person" || t === "organisation" || t === "appg" ? t : "person") as EntityType;
        return Number.isFinite(id) ? { entityType, id, label: s, slug: s, subtitle: null } as PickedEntity : null;
      };
      const fromP = parseRef(from);
      const toP = parseRef(to);
      if (fromP && toP) {
        setFromPick(fromP);
        setToPick(toP);
        setMode("path");
      }
    }
  }, [searchString]);

  const loadEgoGraph = React.useCallback(async () => {
    if (!explorePick) return;
    setError(null);
    setLoading(true);
    setEgoData(null);
    try {
      let url = `/api/graph/ego?entity=${encodeURIComponent(toGraphParam(explorePick))}&depth=${graphDepth}&limit=${egoLimit}`;
      if (dateFrom) url += `&dateFrom=${encodeURIComponent(dateFrom)}`;
      if (dateTo) url += `&dateTo=${encodeURIComponent(dateTo)}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      const data = (await res.json()) as EgoGraphResponse;
      setEgoData(data);
      setGraphResetNonce((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }, [explorePick, graphDepth, egoLimit, dateFrom, dateTo]);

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
      let pathUrl = `/api/graph/path?from=${encodeURIComponent(fromStr)}&to=${encodeURIComponent(toStr)}&maxDepth=${maxDepth}`;
      if (dateFrom) pathUrl += `&dateFrom=${encodeURIComponent(dateFrom)}`;
      if (dateTo) pathUrl += `&dateTo=${encodeURIComponent(dateTo)}`;
      const [pathRes, sharedRes] = await Promise.all([
        fetch(pathUrl),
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
          amount: "amount" in e ? (e as { amount?: string | null }).amount ?? null : null,
        }));
        setEgoData({
          center: pathData.path.nodes[0],
          nodes,
          links,
        });
        setGraphResetNonce((n) => n + 1);
      } else {
        setEgoData(null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }, [fromPick, toPick, maxDepth, dateFrom, dateTo]);

  const graphData = React.useMemo(() => {
    if (!egoData) return { nodes: [], links: [] };
    const nodes = egoData.nodes.filter((n) => !hiddenNodeIds.has(n.id));
    const visibleIds = new Set(nodes.map((n) => n.id));
    const links = egoData.links.filter(
      (l) => visibleIds.has(l.source) && visibleIds.has(l.target)
    );
    return { nodes, links };
  }, [egoData, hiddenNodeIds]);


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
            Choose <strong>Explore network</strong> to load donations, interests, and travel links around one entity up to a set depth.
            Choose <strong>Find path</strong> to search for a shortest chain between two entities (when the API finds one). Use the date range to
            limit evidence to a period. After a graph loads, use pan (drag background), zoom (wheel), and the toolbar to reset the view.
          </p>

          <div className="mt-4 flex flex-wrap gap-2 relative z-20">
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

          <Card className="mt-4 p-4 border-border/80 overflow-visible relative z-50 bg-background">
            {mode === "explore" ? (
              <div className="flex flex-wrap items-end gap-4 min-w-0">
                <div className="flex-1 min-w-0 sm:min-w-[200px]">
                  <GraphEntityPicker
                    label="Start from"
                    value={explorePick}
                    onChange={setExplorePick}
                    placeholder="Type a name to search…"
                  />
                </div>
                <div className="w-24">
                  <label className="text-xs font-medium text-muted-foreground">Depth</label>
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={graphDepth}
                    onChange={(e) => setGraphDepth(Math.min(8, Math.max(1, parseInt(e.target.value || "3", 10))))}
                    className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-2 text-sm"
                  />
                </div>
                <div className="w-28">
                  <label className="text-xs font-medium text-muted-foreground">Node limit</label>
                  <select
                    value={String(egoLimit)}
                    onChange={(e) => setEgoLimit(parseInt(e.target.value, 10))}
                    className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-2 text-sm"
                  >
                    {[250, 500, 750, 1000, 1500, 2000].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="w-36">
                  <label className="text-xs font-medium text-muted-foreground">Date range</label>
                  <select
                    value={datePreset}
                    onChange={(e) => setDatePreset(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-2 text-sm"
                  >
                    {DATE_PRESETS.map((p) => (
                      <option key={p.value || "_"} value={p.value}>{p.label}</option>
                    ))}
                  </select>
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
                      max={10}
                      value={maxDepth}
                      onChange={(e) => setMaxDepth(Math.min(10, Math.max(1, parseInt(e.target.value || "5", 10))))}
                      className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-2 text-sm"
                    />
                  </div>
                  <div className="w-32">
                    <label className="text-xs font-medium text-muted-foreground">Date range</label>
                    <select
                      value={datePreset}
                      onChange={(e) => setDatePreset(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-2 text-sm"
                    >
                      {DATE_PRESETS.map((p) => (
                        <option key={p.value || "_"} value={p.value}>{p.label}</option>
                      ))}
                    </select>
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

            {egoData && (
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const params = new URLSearchParams();
                    params.set("mode", mode);
                    if (mode === "explore" && explorePick) {
                      params.set("explore", toGraphParam(explorePick));
                      params.set("label", explorePick.label);
                      if (explorePick.slug) params.set("slug", explorePick.slug);
                      params.set("depth", String(graphDepth));
                      params.set("limit", String(egoLimit));
                    } else if (mode === "path" && fromPick && toPick) {
                      params.set("from", toGraphParam(fromPick));
                      params.set("to", toGraphParam(toPick));
                      params.set("maxDepth", String(maxDepth));
                    }
                    if (datePreset) params.set("datePreset", datePreset);
                    if (dateFrom) params.set("dateFrom", dateFrom);
                    if (dateTo) params.set("dateTo", dateTo);
                    const url = `${window.location.origin}${window.location.pathname}?${params.toString()}`;
                    void navigator.clipboard.writeText(url);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border hover:bg-muted/60 text-sm"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy link
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!egoData) return;
                    const exportData = {
                      nodes: egoData.nodes.map((n) => ({
                        id: n.id,
                        entityType: n.entityType,
                        entityId: n.entityId,
                        name: n.name,
                        slug: n.slug,
                      })),
                      edges: egoData.links.map((l) => ({
                        source: l.source,
                        target: l.target,
                        relationType: l.relationType,
                        label: l.label,
                        recordId: l.recordId,
                        recordTitle: l.recordTitle,
                        recordDate: l.recordDate,
                      })),
                    };
                    const blob = new Blob([JSON.stringify(exportData, null, 2)], {
                      type: "application/json",
                    });
                    const a = document.createElement("a");
                    a.href = URL.createObjectURL(blob);
                    a.download = "graph-export.json";
                    a.click();
                    URL.revokeObjectURL(a.href);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border hover:bg-muted/60 text-sm"
                  title="Download nodes and edges as JSON"
                >
                  <Download className="w-3.5 h-3.5" /> Export JSON
                </button>
              </div>
            )}
          </Card>

          <div className="mt-3 flex flex-wrap gap-3 text-xs text-muted-foreground">
            <span className="font-medium">Nodes:</span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full" style={{ backgroundColor: NODE_COLORS.person }} /> Person
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full" style={{ backgroundColor: NODE_COLORS.organisation }} /> Organisation
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full" style={{ backgroundColor: NODE_COLORS.appg }} /> APPG
            </span>
            <span className="mx-1">·</span>
            <span className="font-medium">Connections:</span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-0.5 rounded" style={{ backgroundColor: "#14b8a6" }} /> Donations
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-0.5 rounded" style={{ backgroundColor: "#6366f1" }} /> Interests
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-0.5 rounded" style={{ backgroundColor: "#f59e0b" }} /> Travel
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-0.5 rounded" style={{ backgroundColor: "#64748b" }} /> Officer/Director
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-0.5 rounded" style={{ backgroundColor: "#8b5cf6" }} /> APPG support
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-0.5 rounded" style={{ backgroundColor: "#e11d48" }} /> Lobbied
            </span>
            <span className="mx-1">·</span>
            <span className="font-medium">Hover node:</span>
            <span>× hide</span>
            <span>○ pin</span>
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
                  ? "Pick an entity and click Explore to see its connections."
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
            <div className="absolute top-4 right-4 z-20 flex flex-col items-end gap-2">
              {queueRemaining > 0 && (
                <div className="flex flex-wrap items-center justify-end gap-2 rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-sm">
                  <span className="text-foreground">
                    {queueRemaining} more in investigations queue
                  </span>
                  <button
                    type="button"
                    className="rounded-md bg-primary px-2 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                    onClick={() => {
                      const next = shiftNextExplore();
                      if (!next) {
                        setQueueRemaining(0);
                        return;
                      }
                      const params = new URLSearchParams({
                        explore: next.ref,
                        label: next.label,
                        slug: next.slug,
                        mode: "explore",
                      });
                      setLocation(`/graph-explorer?${params.toString()}`);
                    }}
                  >
                    Next in queue
                  </button>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-end gap-2">
                <span className="text-sm font-medium text-foreground bg-white/95 dark:bg-slate-800/95 border border-border px-3 py-1.5 rounded-lg shadow-sm">
                  {graphData.nodes.length} nodes · {graphData.links.length} connection{graphData.links.length !== 1 ? "s" : ""}
                </span>
                <div className="flex rounded-lg border border-border bg-white/95 dark:bg-slate-800/95 p-0.5 shadow-sm">
                  <button
                    type="button"
                    onClick={() => setViewLayout("graph")}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium ${
                      viewLayout === "graph" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted/80"
                    }`}
                    title="Radial graph"
                  >
                    <Network className="h-3.5 w-3.5" />
                    Graph
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewLayout("cards")}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium ${
                      viewLayout === "cards" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted/80"
                    }`}
                    title="Layered card tree"
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    Cards
                  </button>
                </div>
              </div>
              {hiddenNodeIds.size > 0 && viewLayout === "graph" && (
                <button
                  type="button"
                  onClick={() => setHiddenNodeIds(new Set())}
                  className="text-xs px-2 py-1 rounded-lg border border-border bg-white/95 hover:bg-muted/60"
                >
                  Restore {hiddenNodeIds.size} hidden node{hiddenNodeIds.size !== 1 ? "s" : ""}
                </button>
              )}
              {viewLayout === "graph" && (
                <button
                  type="button"
                  onClick={() => setGraphResetNonce((n) => n + 1)}
                  className="text-xs px-2 py-1 rounded-lg border border-border bg-white/95 hover:bg-muted/60"
                >
                  Reset pan & zoom
                </button>
              )}
            </div>
            {viewLayout === "graph" ? (
            <ConnectionGraph
              center={egoData.center}
              nodes={graphData.nodes}
              links={graphData.links}
              width={dimensions.width}
              height={dimensions.height}
              resetNonce={graphResetNonce}
              hiddenNodeIds={hiddenNodeIds}
              pinnedNodeIds={pinnedNodeIds}
              onHideNode={(id) => setHiddenNodeIds((s) => new Set([...s, id]))}
              onPinNode={(id) =>
                setPinnedNodeIds((s) => {
                  const next = new Set(s);
                  if (next.has(id)) next.delete(id);
                  else next.add(id);
                  return next;
                })
              }
              onLinkClick={(l) => {
                const srcNode = graphData.nodes.find((n) => n.id === l.source);
                const tgtNode = graphData.nodes.find((n) => n.id === l.target);
                setSelectedEdge({
                  relationType: l.relationType,
                  label: l.label,
                  directness: l.directness ?? "direct",
                  confidenceBand: "medium",
                  reviewStatus: "human_checked",
                  recordId: l.recordId,
                  recordTitle: l.recordTitle,
                  recordDate: l.recordDate,
                  sourceId: l.sourceId,
                  sourceName: l.sourceName,
                  sourceNodeName: srcNode?.name,
                  targetNodeName: tgtNode?.name,
                  amount: l.amount ?? null,
                });
                setSheetOpen(true);
              }}
            />
            ) : (
              <div className="h-full min-h-[50vh] w-full overflow-y-auto bg-slate-50 dark:bg-slate-950/50">
                <GraphExplorerCardTree
                  centerKey={`${egoData.center.entityType}:${egoData.center.entityId}`}
                  nodes={graphData.nodes}
                  links={graphData.links}
                  onLinkActivate={(l) => {
                    const srcNode = graphData.nodes.find((n) => n.id === l.source);
                    const tgtNode = graphData.nodes.find((n) => n.id === l.target);
                    setSelectedEdge({
                      relationType: l.relationType,
                      label: l.label,
                      directness: l.directness ?? "direct",
                      confidenceBand: "medium",
                      reviewStatus: "human_checked",
                      recordId: l.recordId,
                      recordTitle: l.recordTitle,
                      recordDate: l.recordDate,
                      sourceId: l.sourceId,
                      sourceName: l.sourceName,
                      sourceNodeName: srcNode?.name,
                      targetNodeName: tgtNode?.name,
                      amount: l.amount ?? null,
                    });
                    setSheetOpen(true);
                  }}
                />
              </div>
            )}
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

      <GraphEvidenceSheet open={sheetOpen} onOpenChange={setSheetOpen} selectedEdge={selectedEdge} />
    </div>
  );
}
