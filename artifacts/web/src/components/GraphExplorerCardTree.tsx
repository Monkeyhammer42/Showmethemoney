/**
 * Family-tree style layout: center at top, BFS layers cascade downward.
 * Collapsible layers; horizontal carousel for wide layers; pin freezes auto-scroll.
 */
import * as React from "react";
import { ChevronDown, Pin, PinOff } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Card } from "@/components/shared";
import { getEntityRoute } from "@/lib/routes";
import { formatMoney } from "@/lib/format";
import { describeEdgeDirection, getRelationVisual } from "@/lib/influenceTokens";
import type { GraphNode, LinkData } from "@/components/ConnectionGraph";

const NODE_COLORS: Record<string, string> = {
  person: "#0ea5e9",
  organisation: "#8b5cf6",
  appg: "#f59e0b",
};

const CAROUSEL_AUTO_MS = 4500;
const MAX_VISIBLE_BEFORE_CAROUSEL = 5;

function buildAdjacency(nodes: GraphNode[], links: LinkData[]): Map<string, Set<string>> {
  const adj = new Map<string, Set<string>>();
  for (const n of nodes) adj.set(n.id, new Set());
  for (const l of links) {
    if (!adj.has(l.source)) adj.set(l.source, new Set());
    if (!adj.has(l.target)) adj.set(l.target, new Set());
    adj.get(l.source)!.add(l.target);
    adj.get(l.target)!.add(l.source);
  }
  return adj;
}

/** Shortest-path depth from center (undirected BFS). */
export function computeLayerDepths(centerKey: string, nodes: GraphNode[], links: LinkData[]): Map<string, number> {
  const adj = buildAdjacency(nodes, links);
  const depth = new Map<string, number>();
  const q: string[] = [centerKey];
  depth.set(centerKey, 0);
  while (q.length) {
    const cur = q.shift()!;
    const d = depth.get(cur)!;
    for (const nb of adj.get(cur) ?? []) {
      if (!depth.has(nb)) {
        depth.set(nb, d + 1);
        q.push(nb);
      }
    }
  }
  for (const n of nodes) {
    if (!depth.has(n.id)) depth.set(n.id, 999);
  }
  return depth;
}

function groupByLayer(nodes: GraphNode[], depths: Map<string, number>): Map<number, GraphNode[]> {
  const layers = new Map<number, GraphNode[]>();
  for (const n of nodes) {
    const d = depths.get(n.id) ?? 999;
    if (!layers.has(d)) layers.set(d, []);
    layers.get(d)!.push(n);
  }
  for (const [, arr] of layers) {
    arr.sort((a, b) => a.name.localeCompare(b.name));
  }
  return layers;
}

type Props = {
  centerKey: string;
  nodes: GraphNode[];
  links: LinkData[];
  onLinkActivate: (link: LinkData) => void;
};

export function GraphExplorerCardTree({ centerKey, nodes, links, onLinkActivate }: Props) {
  const depths = React.useMemo(
    () => computeLayerDepths(centerKey, nodes, links),
    [centerKey, nodes, links],
  );
  const layers = React.useMemo(() => groupByLayer(nodes, depths), [nodes, depths]);
  const maxDepth = React.useMemo(() => {
    let m = 0;
    for (const d of depths.values()) {
      if (d < 500 && d > m) m = d;
    }
    return m;
  }, [depths]);

  const [openLayers, setOpenLayers] = React.useState<Record<number, boolean>>(() => {
    const o: Record<number, boolean> = {};
    for (let d = 0; d <= maxDepth; d++) o[d] = true;
    return o;
  });

  const [pinnedByLayer, setPinnedByLayer] = React.useState<Record<number, string | null>>({});
  const scrollRefs = React.useRef<Record<number, HTMLDivElement | null>>({});
  const carouselTimers = React.useRef<Record<number, ReturnType<typeof setInterval> | null>>({});

  const setScrollRef = (depth: number) => (el: HTMLDivElement | null) => {
    scrollRefs.current[depth] = el;
  };

  React.useEffect(() => {
    return () => {
      for (const k of Object.keys(carouselTimers.current)) {
        const t = carouselTimers.current[Number(k)];
        if (t) clearInterval(t);
      }
    };
  }, []);

  React.useEffect(() => {
    const id = requestAnimationFrame(() => {
      for (let d = 0; d <= maxDepth; d++) {
        const el = scrollRefs.current[d];
        const pinned = pinnedByLayer[d];
        const prev = carouselTimers.current[d];
        if (prev) clearInterval(prev);
        carouselTimers.current[d] = null;
        if (!el || pinned) continue;
        const row = layers.get(d);
        if (!row || row.length <= MAX_VISIBLE_BEFORE_CAROUSEL) continue;

        carouselTimers.current[d] = setInterval(() => {
          const box = scrollRefs.current[d];
          if (!box || pinnedByLayer[d]) return;
          const step = Math.min(box.clientWidth * 0.4, 280);
          const maxScroll = box.scrollWidth - box.clientWidth;
          if (maxScroll <= 0) return;
          let next = box.scrollLeft + step;
          if (next >= maxScroll - 4) next = 0;
          box.scrollTo({ left: next, behavior: "smooth" });
        }, CAROUSEL_AUTO_MS);
      }
    });
    return () => {
      cancelAnimationFrame(id);
      for (const k of Object.keys(carouselTimers.current)) {
        const t = carouselTimers.current[Number(k)];
        if (t) clearInterval(t);
      }
    };
  }, [maxDepth, layers, pinnedByLayer, openLayers]);

  const edgesBetweenLayers = React.useMemo(() => {
    const byGap = new Map<string, LinkData[]>();
    for (const l of links) {
      const ds = depths.get(l.source) ?? 999;
      const dt = depths.get(l.target) ?? 999;
      const lo = Math.min(ds, dt);
      const hi = Math.max(ds, dt);
      if (hi !== lo + 1) continue;
      const gap = `${lo}-${hi}`;
      if (!byGap.has(gap)) byGap.set(gap, []);
      byGap.get(gap)!.push(l);
    }
    return byGap;
  }, [links, depths]);

  return (
    <div className="w-full space-y-2 px-4 py-6 pb-24">
      <p className="text-xs text-muted-foreground max-w-2xl">
        Layers are shortest-path distance from the start entity (undirected). Collapse a layer to hide it. Pin a card to
        pause auto-scroll on that row.
      </p>
      {Array.from({ length: maxDepth + 1 }, (_, depth) => {
        const row = layers.get(depth) ?? [];
        if (row.length === 0) return null;
        const isOpen = openLayers[depth] !== false;
        const pinnedId = pinnedByLayer[depth] ?? null;
        const useCarousel = row.length > MAX_VISIBLE_BEFORE_CAROUSEL;

        return (
          <div key={depth} className="space-y-1">
            <Collapsible
              open={isOpen}
              onOpenChange={(o) => setOpenLayers((s) => ({ ...s, [depth]: o }))}
            >
              <CollapsibleTrigger className="flex w-full items-center justify-between rounded-lg border border-border bg-card/80 px-3 py-2 text-left hover:bg-muted/50">
                <span className="text-sm font-semibold">
                  {depth === 0 ? "Start" : `Connections — step ${depth}`}{" "}
                  <span className="font-normal text-muted-foreground">({row.length})</span>
                </span>
                <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`} />
              </CollapsibleTrigger>
              <CollapsibleContent className="pt-2">
                <div
                  ref={setScrollRef(depth)}
                  className={`flex gap-3 pb-2 ${
                    useCarousel ? "overflow-x-auto scroll-smooth snap-x snap-mandatory px-1" : "flex-wrap"
                  }`}
                  style={useCarousel ? { scrollbarWidth: "thin" } : undefined}
                >
                  {row.map((node) => {
                    const pinned = pinnedId === node.id;
                    const href = node.slug ? getEntityRoute(node.entityType, node.slug) : null;
                    return (
                      <Card
                        key={node.id}
                        className={`relative min-w-[200px] max-w-[260px] shrink-0 snap-center border-border/90 p-3 ${
                          pinned ? "ring-2 ring-primary/50" : ""
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div
                            className="min-w-0 flex-1 cursor-pointer"
                            onClick={() => href && window.open(href, "_blank")}
                            title={href ? "Open profile" : undefined}
                          >
                            <div
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: NODE_COLORS[node.entityType] ?? "#94a3b8" }}
                            />
                            <div className="mt-1 font-medium leading-tight text-foreground line-clamp-2">{node.name}</div>
                            <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{node.entityType}</div>
                          </div>
                          <button
                            type="button"
                            className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                            title={pinned ? "Unpin (resume carousel)" : "Pin (pause carousel)"}
                            onClick={() =>
                              setPinnedByLayer((s) => ({
                                ...s,
                                [depth]: pinned ? null : node.id,
                              }))
                            }
                          >
                            {pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
                          </button>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              </CollapsibleContent>
            </Collapsible>

            {depth < maxDepth && isOpen && (
              <div className="border-t border-dashed border-border/80 pt-2">
                <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground mb-1.5">
                  Links to next layer
                </div>
                <div className="flex max-h-64 flex-wrap gap-2 overflow-y-auto pr-1">
                  {(edgesBetweenLayers.get(`${depth}-${depth + 1}`) ?? []).map((link) => {
                    const src = nodes.find((n) => n.id === link.source);
                    const tgt = nodes.find((n) => n.id === link.target);
                    const v = getRelationVisual(link.relationType);
                    return (
                      <button
                        key={`${link.source}-${link.target}-${link.recordId}`}
                        type="button"
                        className="max-w-full rounded-full border border-border bg-muted/40 px-2.5 py-1 text-left text-xs hover:bg-muted/80"
                        title={[
                          describeEdgeDirection(link.relationType, src?.name ?? link.source, tgt?.name ?? link.target),
                          link.amount ? formatMoney(link.amount) : "",
                          link.label ?? "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                        onClick={() => onLinkActivate(link)}
                      >
                        <span className="font-medium text-foreground">{v.friendlyLabel}</span>
                        {link.amount && (
                          <span className="ml-1.5 tabular-nums text-teal-700 dark:text-teal-300">
                            {formatMoney(link.amount)}
                          </span>
                        )}
                        <span className="block truncate text-[10px] text-muted-foreground">
                          {src?.name ?? link.source} → {tgt?.name ?? link.target}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
