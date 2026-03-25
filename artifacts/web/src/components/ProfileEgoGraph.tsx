/**
 * Ego network graph + card tree for profile pages (same behaviour as Graph Explorer, smaller scope).
 */
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Loader2, AlertCircle, Network, LayoutGrid, ExternalLink } from "lucide-react";
import { ConnectionGraph, type LinkData } from "@/components/ConnectionGraph";
import { GraphExplorerCardTree } from "@/components/GraphExplorerCardTree";
import { GraphEvidenceSheet, type SelectedGraphEdge } from "@/components/GraphEvidenceSheet";
import { getGraphExplorerExploreRoute } from "@/lib/routes";
import { Card } from "@/components/shared";

type EntityType = "person" | "organisation" | "appg";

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

type Props = {
  entityType: EntityType;
  entityId: number;
  name: string;
  slug: string;
  title?: string;
  description?: string;
  graphDepth?: number;
  limit?: number;
};

function toSelectedEdge(
  l: LinkData,
  nodes: Array<{ id: string; name: string }>,
): SelectedGraphEdge {
  const srcNode = nodes.find((n) => n.id === l.source);
  const tgtNode = nodes.find((n) => n.id === l.target);
  return {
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
  };
}

export function ProfileEgoGraph({
  entityType,
  entityId,
  name,
  slug,
  title = "Network graph",
  description = "Same graph and card-tree views as the Graph Explorer: hover edges for amounts and direction, click for evidence.",
  graphDepth = 3,
  limit = 150,
}: Props) {
  const [viewLayout, setViewLayout] = React.useState<"graph" | "cards">("graph");
  const [hiddenNodeIds, setHiddenNodeIds] = React.useState<Set<string>>(new Set());
  const [pinnedNodeIds, setPinnedNodeIds] = React.useState<Set<string>>(new Set());
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [selectedEdge, setSelectedEdge] = React.useState<SelectedGraphEdge | null>(null);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = React.useState({ width: 800, height: 420 });

  const entityParam = `${entityType}:${entityId}`;

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const { width, height } = entries[0]?.contentRect ?? { width: 800, height: 420 };
      setDimensions({ width: Math.max(280, width), height: Math.max(360, height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { data: egoData, isLoading, isError, error } = useQuery({
    queryKey: ["profile-ego-graph", entityType, entityId, graphDepth, limit],
    queryFn: async () => {
      const url = `/api/graph/ego?entity=${encodeURIComponent(entityParam)}&depth=${graphDepth}&limit=${limit}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return res.json() as Promise<EgoGraphResponse>;
    },
  });

  React.useEffect(() => {
    setHiddenNodeIds(new Set());
    setPinnedNodeIds(new Set());
  }, [entityParam, graphDepth, limit]);

  const graphData = React.useMemo(() => {
    if (!egoData) return { nodes: [] as EgoGraphResponse["nodes"], links: [] as EgoGraphResponse["links"] };
    const nodes = egoData.nodes.filter((n) => !hiddenNodeIds.has(n.id));
    const visibleIds = new Set(nodes.map((n) => n.id));
    const links = egoData.links.filter((l) => visibleIds.has(l.source) && visibleIds.has(l.target));
    return { nodes, links };
  }, [egoData, hiddenNodeIds]);

  const openEdge = React.useCallback(
    (l: LinkData) => {
      setSelectedEdge(toSelectedEdge(l, graphData.nodes));
      setSheetOpen(true);
    },
    [graphData.nodes],
  );

  return (
    <Card className="overflow-hidden border-border/90 p-0">
      <div className="border-b border-border/80 bg-muted/30 px-4 py-3 sm:px-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-foreground">{title}</h2>
            <p className="mt-1 text-sm text-muted-foreground max-w-3xl">{description}</p>
          </div>
          <Link
            href={getGraphExplorerExploreRoute(entityType, entityId, name, slug)}
            className="inline-flex shrink-0 items-center gap-1.5 text-sm font-medium text-primary hover:underline"
          >
            Open in Graph Explorer <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      <div ref={containerRef} className="relative min-h-[380px]">
        {isLoading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/60">
            <Loader2 className="h-10 w-10 animate-spin text-primary" />
          </div>
        )}

        {isError && (
          <div className="flex items-start gap-2 p-4 text-sm text-red-800 dark:text-red-200">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            {error instanceof Error ? error.message : "Could not load graph"}
          </div>
        )}

        {egoData && graphData.nodes.length === 0 && !isLoading && (
          <div className="p-6 text-sm text-muted-foreground">No graph nodes returned.</div>
        )}

        {egoData && graphData.nodes.length > 0 && (
          <>
            <div className="absolute right-3 top-3 z-20 flex flex-col items-end gap-2">
              <div className="flex flex-wrap items-center justify-end gap-2">
                <span className="text-xs font-medium text-foreground bg-background/95 border border-border px-2.5 py-1 rounded-md shadow-sm">
                  {graphData.nodes.length} nodes · {graphData.links.length} links
                </span>
                <div className="flex rounded-lg border border-border bg-background/95 p-0.5 shadow-sm">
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
                  className="text-xs px-2 py-1 rounded-lg border border-border bg-background/95 hover:bg-muted/60"
                >
                  Restore {hiddenNodeIds.size} hidden
                </button>
              )}
            </div>

            {viewLayout === "graph" ? (
              <div className="h-[min(52vh,520px)] w-full min-h-[360px]">
                <ConnectionGraph
                  center={egoData.center}
                  nodes={graphData.nodes}
                  links={graphData.links}
                  width={dimensions.width}
                  height={dimensions.height}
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
                  onLinkClick={openEdge}
                />
              </div>
            ) : (
              <div className="max-h-[min(70vh,640px)] w-full overflow-y-auto bg-slate-50 dark:bg-slate-950/50">
                <GraphExplorerCardTree
                  centerKey={`${egoData.center.entityType}:${egoData.center.entityId}`}
                  nodes={graphData.nodes}
                  links={graphData.links}
                  onLinkActivate={openEdge}
                />
              </div>
            )}
          </>
        )}
      </div>

      <GraphEvidenceSheet open={sheetOpen} onOpenChange={setSheetOpen} selectedEdge={selectedEdge} />
    </Card>
  );
}
