/**
 * Ego network graph + card tree for profile pages (same behaviour as Graph Explorer, smaller scope).
 */
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Loader2, AlertCircle, Network, List } from "lucide-react";
import { ConnectionGraph, ConnectionsLegend, ConnectionsList, type LinkData } from "@/components/ConnectionGraph";
import { GraphEvidenceSheet, type SelectedGraphEdge } from "@/components/GraphEvidenceSheet";
import { getGraphExplorerExploreRoute } from "@/lib/routes";
import { Window } from "@/components/shared";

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
    reviewStatus?: string;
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
    reviewStatus: l.reviewStatus ?? "auto_ingested",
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
  title = "Connections map",
  description = "People and organisations linked to this profile through published records. Select a line for its evidence, or switch to the list view.",
  graphDepth = 3,
  limit = 150,
}: Props) {
  const [viewLayout, setViewLayout] = React.useState<"graph" | "list">("graph");
  const [hiddenNodeIds, setHiddenNodeIds] = React.useState<Set<string>>(new Set());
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

  const toggleCls = (on: boolean) => `btn-bevel !py-1 text-sm`;

  return (
    <Window
      title={title}
      icon={<Network className="h-4 w-4" />}
      bodyClassName="p-0"
      actions={
        <Link
          href={getGraphExplorerExploreRoute(entityType, entityId, name, slug)}
          className="text-xs font-normal text-white underline underline-offset-2 hover:decoration-2 whitespace-nowrap"
        >
          Open full map
        </Link>
      }
    >
      <div className="border-b border-[#b1b4b6] bg-[#f7f6f0] px-4 py-3 space-y-3">
        <p className="text-sm text-[#3f474b] max-w-3xl">{description}</p>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <ConnectionsLegend />
          <div className="flex items-center gap-1" role="group" aria-label="View">
            <button type="button" className={toggleCls(viewLayout === "graph")} aria-pressed={viewLayout === "graph"} onClick={() => setViewLayout("graph")}>
              <Network className="h-4 w-4" aria-hidden="true" /> Map
            </button>
            <button type="button" className={toggleCls(viewLayout === "list")} aria-pressed={viewLayout === "list"} onClick={() => setViewLayout("list")}>
              <List className="h-4 w-4" aria-hidden="true" /> List
            </button>
          </div>
        </div>
        {egoData && (
          <p className="text-xs text-[#505a5f]">
            {graphData.nodes.length} entities · {graphData.links.length} records. Lines show that a record exists; they do not suggest cause or wrongdoing.
            {hiddenNodeIds.size > 0 && (
              <>
                {" "}
                <button type="button" className="link" onClick={() => setHiddenNodeIds(new Set())}>
                  Show {hiddenNodeIds.size} hidden
                </button>
              </>
            )}
          </p>
        )}
      </div>

      <div ref={containerRef} className="relative min-h-[380px]">
        {isLoading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/70" role="status">
            <Loader2 className="h-10 w-10 animate-spin text-[#1d70b8]" aria-hidden="true" />
            <span className="sr-only">Loading connections</span>
          </div>
        )}

        {isError && (
          <div className="flex items-start gap-2 p-4 text-sm text-[#942514]" role="alert">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            {error instanceof Error ? error.message : "Could not load connections"}
          </div>
        )}

        {egoData && graphData.nodes.length <= 1 && !isLoading && (
          <div className="p-6 text-sm text-[#505a5f]">No linked people or organisations yet.</div>
        )}

        {egoData && graphData.nodes.length > 1 &&
          (viewLayout === "graph" ? (
            <div className="h-[min(62vh,600px)] w-full min-h-[380px]">
              <ConnectionGraph
                center={egoData.center}
                nodes={graphData.nodes}
                links={graphData.links}
                width={dimensions.width}
                height={dimensions.height}
                onHideNode={(id) => setHiddenNodeIds((s) => new Set([...s, id]))}
                onLinkClick={openEdge}
              />
            </div>
          ) : (
            <div className="max-h-[min(70vh,640px)] overflow-y-auto px-4 py-2">
              <ConnectionsList
                centerKey={`${egoData.center.entityType}:${egoData.center.entityId}`}
                nodes={graphData.nodes}
                links={graphData.links}
                onLinkActivate={openEdge}
              />
            </div>
          ))}
      </div>

      <GraphEvidenceSheet open={sheetOpen} onOpenChange={setSheetOpen} selectedEdge={selectedEdge} />
    </Window>
  );
}
