/**
 * Connections map — an accessible, deterministic node-link diagram.
 *
 * Design choices (see docs/MVP_STATUS.md, "Connections map"):
 * - Layout: the selected profile sits in the middle; directly linked entities sit on the
 *   first ring (grouped by type, then A–Z); entities two steps away sit on the next ring,
 *   close to the entity they connect through. No physics, so it looks the same every time.
 * - Identity is never colour alone: each type has its own colour AND shape
 *   (person = circle, organisation = square, APPG = diamond), and every node is labelled.
 * - Line style shows evidence: solid = taken from an official record,
 *   dashed = inferred (e.g. matched by name only). Lines are neutral grey; they show that
 *   a record exists, not cause or wrongdoing.
 * - Keyboard: every node can be reached with Tab; Enter/Space selects it. The list view
 *   (ConnectionsList) gives the same information as a table.
 */
import * as React from "react";
import { createPortal } from "react-dom";
import { Link } from "wouter";
import { getEntityRoute } from "@/lib/routes";
import { formatDate, formatMoney } from "@/lib/format";
import { describeEdgeDirection, getRelationVisual } from "@/lib/influenceTokens";
import { cn } from "@/lib/utils";

type EntityType = "person" | "organisation" | "appg";

export type GraphNode = {
  id: string;
  entityType: EntityType;
  entityId: number;
  name: string;
  slug: string | null;
  donated?: number;
  received?: number;
  interests?: number;
  travel?: number;
};

export type LinkData = {
  source: string;
  target: string;
  relationType: string;
  label: string | null;
  directness?: string;
  reviewStatus?: string;
  recordId: number;
  recordTitle: string;
  recordDate: string | null;
  sourceId: number;
  sourceName: string;
  amount?: string | null;
};

/* Categorical slots 1–3 of the validated reference palette (all-pairs CVD-safe, light surface).
   Orange and aqua are below 3:1 on white, so every mark also gets a dark outline and a visible label. */
export const ENTITY_STYLE: Record<EntityType, { color: string; label: string; plural: string }> = {
  person: { color: "#257de0", label: "Person", plural: "People" },
  organisation: { color: "#f47230", label: "Organisation", plural: "Organisations" },
  appg: { color: "#00b894", label: "APPG", plural: "APPGs" },
};

const TYPE_ORDER: Record<EntityType, number> = { organisation: 0, person: 1, appg: 2 };
const INK = "#0b0c0c";
const LINE = "#6f777b";
const LINE_ACTIVE = "#0b0c0c";
const SURFACE = "#ffffff";
const NODE_SIZE = 10; // half-size of a node mark
const CENTER_SIZE = 15;
const LABEL_MAX = 34;

function isInferred(l: LinkData) {
  return !!l.directness && l.directness !== "direct";
}

function nodeKey(x: string | GraphNode) {
  return typeof x === "string" ? x : x.id;
}

/** Group links by unordered node pair, dropping exact duplicates of the same record. */
export function groupLinks(links: LinkData[]) {
  const groups = new Map<string, { a: string; b: string; links: LinkData[] }>();
  for (const l of links) {
    const s = nodeKey(l.source);
    const t = nodeKey(l.target);
    if (s === t) continue;
    const [a, b] = s < t ? [s, t] : [t, s];
    const k = `${a}|${b}`;
    let g = groups.get(k);
    if (!g) {
      g = { a, b, links: [] };
      groups.set(k, g);
    }
    // One entry per record: the same record can appear once from each side of the pair.
    if (!g.links.some((x) => x.recordId === l.recordId)) g.links.push(l);
  }
  return [...groups.values()].map((g) => ({
    ...g,
    key: `${g.a}|${g.b}`,
    // A pair counts as "recorded" if any of its records is direct; only all-inferred pairs are dashed.
    inferred: g.links.every(isInferred),
  }));
}

type Pos = { x: number; y: number; angle: number; depth: number };

function computeLayout(nodes: GraphNode[], groups: ReturnType<typeof groupLinks>, centerKey: string) {
  const pos = new Map<string, Pos>();
  if (nodes.length === 0) return { pos, radius: 0 };
  const ids = new Set(nodes.map((n) => n.id));
  const root = ids.has(centerKey) ? centerKey : nodes[0].id;
  const adj = new Map<string, string[]>();
  for (const g of groups) {
    if (!ids.has(g.a) || !ids.has(g.b)) continue;
    (adj.get(g.a) ?? adj.set(g.a, []).get(g.a)!).push(g.b);
    (adj.get(g.b) ?? adj.set(g.b, []).get(g.b)!).push(g.a);
  }
  // Breadth-first depth from the centre
  const depth = new Map<string, number>([[root, 0]]);
  const queue = [root];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const nb of adj.get(cur) ?? []) {
      if (!depth.has(nb)) {
        depth.set(nb, depth.get(cur)! + 1);
        queue.push(nb);
      }
    }
  }
  const maxDepth = Math.max(0, ...depth.values());
  // Unreachable nodes go on an outer ring
  for (const n of nodes) if (!depth.has(n.id)) depth.set(n.id, maxDepth + 1);

  const byId = new Map(nodes.map((n) => [n.id, n]));
  pos.set(root, { x: 0, y: 0, angle: 0, depth: 0 });
  let radius = 0;
  const rings = Math.max(0, ...depth.values());
  for (let d = 1; d <= rings; d++) {
    const ring = nodes.filter((n) => depth.get(n.id) === d);
    if (ring.length === 0) continue;
    // Space so that neighbouring labels have room: ~30px of arc per node
    const minR = (ring.length * 30) / (2 * Math.PI);
    radius = Math.max(radius + (d === 1 ? 0 : 150), d === 1 ? 150 : 0, minR);
    let ordered: { id: string; want: number }[];
    if (d === 1) {
      ordered = ring
        .slice()
        .sort(
          (a, b) =>
            TYPE_ORDER[a.entityType] - TYPE_ORDER[b.entityType] || a.name.localeCompare(b.name, "en-GB"),
        )
        .map((n, i) => ({ id: n.id, want: (i / ring.length) * 2 * Math.PI - Math.PI / 2 }));
    } else {
      // Want to sit near the parent(s) on the previous ring
      ordered = ring
        .map((n) => {
          const parents = (adj.get(n.id) ?? []).filter((p) => depth.get(p) === d - 1 && pos.has(p));
          let sx = 0;
          let sy = 0;
          for (const p of parents) {
            sx += Math.cos(pos.get(p)!.angle);
            sy += Math.sin(pos.get(p)!.angle);
          }
          const want = parents.length ? Math.atan2(sy, sx) : 0;
          return { id: n.id, want, name: byId.get(n.id)!.name };
        })
        .sort((a, b) => a.want - b.want || a.name.localeCompare(b.name, "en-GB"));
      // Evenly spaced in that order, rotated to best match the wanted angles
      const step = (2 * Math.PI) / ordered.length;
      let off = 0;
      ordered.forEach((o, i) => {
        off += Math.atan2(Math.sin(o.want - i * step), Math.cos(o.want - i * step));
      });
      off /= ordered.length;
      ordered = ordered.map((o, i) => ({ id: o.id, want: off + i * step }));
    }
    for (const o of ordered) {
      pos.set(o.id, { x: Math.cos(o.want) * radius, y: Math.sin(o.want) * radius, angle: o.want, depth: d });
    }
  }
  return { pos, radius };
}

function truncate(s: string, n = LABEL_MAX) {
  return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s;
}

function NodeMark({ type, size, color, stroke, strokeWidth }: { type: EntityType; size: number; color: string; stroke: string; strokeWidth: number }) {
  if (type === "organisation") {
    return <rect x={-size} y={-size} width={size * 2} height={size * 2} rx={2} fill={color} stroke={stroke} strokeWidth={strokeWidth} />;
  }
  if (type === "appg") {
    const s = size * 1.25;
    return <polygon points={`0,${-s} ${s},0 0,${s} ${-s},0`} fill={color} stroke={stroke} strokeWidth={strokeWidth} strokeLinejoin="round" />;
  }
  return <circle r={size} fill={color} stroke={stroke} strokeWidth={strokeWidth} />;
}

/** Legend shown above the map (and reused by the list view). */
export function ConnectionsLegend({ className }: { className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[#0b0c0c]", className)}>
      {(Object.keys(ENTITY_STYLE) as EntityType[]).map((t) => (
        <span key={t} className="inline-flex items-center gap-1.5">
          <svg width="18" height="18" viewBox="-11 -11 22 22" aria-hidden="true">
            <NodeMark type={t} size={7} color={ENTITY_STYLE[t].color} stroke={INK} strokeWidth={1.25} />
          </svg>
          {ENTITY_STYLE[t].label}
        </span>
      ))}
      <span className="inline-flex items-center gap-1.5">
        <svg width="34" height="10" aria-hidden="true">
          <line x1="1" y1="5" x2="33" y2="5" stroke={LINE} strokeWidth="2" />
        </svg>
        From an official record
      </span>
      <span className="inline-flex items-center gap-1.5">
        <svg width="34" height="10" aria-hidden="true">
          <line x1="1" y1="5" x2="33" y2="5" stroke={LINE} strokeWidth="2" strokeDasharray="5 4" />
        </svg>
        Inferred (e.g. name match only)
      </span>
    </div>
  );
}

type Props = {
  center: { entityType: EntityType; entityId: number; name: string; slug: string | null };
  nodes: GraphNode[];
  links: LinkData[];
  width: number;
  height: number;
  hiddenNodeIds?: Set<string>;
  pinnedNodeIds?: Set<string>;
  onLinkClick?: (link: LinkData) => void;
  onHideNode?: (nodeId: string) => void;
  onPinNode?: (nodeId: string) => void;
  /** Increment to reset pan and zoom (e.g. after loading a new graph). */
  resetNonce?: number;
};

type Tip = { x: number; y: number; title: string; lines: string[]; hint: string };

export function ConnectionGraph({
  center,
  nodes,
  links,
  width,
  height,
  onLinkClick,
  onHideNode,
  resetNonce = 0,
}: Props) {
  const svgRef = React.useRef<SVGSVGElement>(null);
  const centerKey = `${center.entityType}:${center.entityId}`;
  const groups = React.useMemo(() => groupLinks(links), [links]);
  const { pos } = React.useMemo(() => computeLayout(nodes, groups, centerKey), [nodes, groups, centerKey]);
  const nodeById = React.useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const neighbours = React.useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const g of groups) {
      (m.get(g.a) ?? m.set(g.a, new Set()).get(g.a)!).add(g.b);
      (m.get(g.b) ?? m.set(g.b, new Set()).get(g.b)!).add(g.a);
    }
    return m;
  }, [groups]);
  const recordCount = React.useMemo(() => {
    const m = new Map<string, number>();
    for (const g of groups) {
      m.set(g.a, (m.get(g.a) ?? 0) + g.links.length);
      m.set(g.b, (m.get(g.b) ?? 0) + g.links.length);
    }
    return m;
  }, [groups]);

  // With many links on a small screen, names would pile on top of each other and run off the edge.
  // Then only the names in focus are shown (this profile, the selected or hovered shape and its
  // neighbours), with a button to show them all. The list below the map always has every name.
  const crowded = nodes.length > (width < 640 ? 10 : 28);
  const [allNames, setAllNames] = React.useState(false);
  const showAllLabels = !crowded || allNames;

  // Fit the whole map into the box. Labels are drawn at a fixed on-screen size, so allow for their width.
  const fitZoom = React.useMemo(() => {
    let z = 1.6;
    const halfW = width / 2 - 12;
    const halfH = height / 2 - 40;
    for (const n of nodes) {
      const p = pos.get(n.id);
      if (!p || (p.x === 0 && p.y === 0)) continue;
      const labelW = showAllLabels ? Math.min(n.name.length, LABEL_MAX) * 7 + NODE_SIZE + 10 : NODE_SIZE + 4;
      if (Math.abs(p.x) > 1) z = Math.min(z, Math.max(0.05, halfW - labelW) / Math.abs(p.x));
      if (Math.abs(p.y) > 1) z = Math.min(z, halfH / Math.abs(p.y));
    }
    return Math.max(0.25, z);
  }, [nodes, pos, width, height, showAllLabels]);
  const [zoom, setZoom] = React.useState(fitZoom);
  const [pan, setPan] = React.useState({ x: 0, y: 0 });
  const [selected, setSelected] = React.useState<string | null>(null);
  const [hovered, setHovered] = React.useState<string | null>(null);
  const [hoverEdge, setHoverEdge] = React.useState<string | null>(null);
  const [tip, setTip] = React.useState<Tip | null>(null);
  const dragRef = React.useRef<{ x: number; y: number; moved: boolean } | null>(null);

  React.useEffect(() => {
    setZoom(fitZoom);
    setPan({ x: 0, y: 0 });
  }, [fitZoom, resetNonce]);
  React.useEffect(() => setSelected(null), [nodes]);

  const focusId = hovered ?? selected;
  const focusSet = focusId ? new Set([focusId, ...(neighbours.get(focusId) ?? [])]) : null;

  const cx = width / 2 + pan.x;
  const cy = height / 2 + pan.y;

  const showNodeTip = (n: GraphNode, clientX: number, clientY: number) => {
    const count = recordCount.get(n.id) ?? 0;
    const linked = neighbours.get(n.id)?.size ?? 0;
    setTip({
      x: clientX,
      y: clientY,
      title: n.name,
      lines: [
        ENTITY_STYLE[n.entityType]?.label ?? n.entityType,
        `${count} record${count === 1 ? "" : "s"} · linked to ${linked} on this map`,
      ],
      hint: n.id === centerKey ? "Profile shown in the middle" : "Click to highlight its links",
    });
  };

  const showEdgeTip = (g: ReturnType<typeof groupLinks>[number], clientX: number, clientY: number) => {
    const a = nodeById.get(g.a)?.name ?? g.a;
    const b = nodeById.get(g.b)?.name ?? g.b;
    const first = g.links[0];
    const lines: string[] = [];
    for (const l of g.links.slice(0, 3)) {
      const src = nodeById.get(nodeKey(l.source))?.name ?? "";
      const tgt = nodeById.get(nodeKey(l.target))?.name ?? "";
      const bits = [describeEdgeDirection(l.relationType, src, tgt)];
      if (l.amount) bits.push(formatMoney(l.amount));
      if (l.recordDate) bits.push(formatDate(l.recordDate));
      lines.push(bits.join(" · "));
    }
    if (g.links.length > 3) lines.push(`+ ${g.links.length - 3} more record${g.links.length - 3 === 1 ? "" : "s"}`);
    lines.push(g.inferred ? "Inferred link" : "From an official record");
    setTip({
      x: clientX,
      y: clientY,
      title: `${a} — ${b}`,
      lines,
      hint: onLinkClick ? `Click to see the evidence${g.links.length > 1 ? " for the first record" : ""}` : getRelationVisual(first.relationType).friendlyLabel,
    });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if ((e.target as Element).closest("[data-node],[data-edge]")) return;
    dragRef.current = { x: e.clientX, y: e.clientY, moved: false };
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 2) d.moved = true;
    setPan((p) => ({ x: p.x + e.clientX - d.x, y: p.y + e.clientY - d.y }));
    dragRef.current = { ...d, x: e.clientX, y: e.clientY };
  };
  const onPointerUp = () => {
    const d = dragRef.current;
    dragRef.current = null;
    if (d && !d.moved) setSelected(null); // click on empty space clears selection
  };

  // Ctrl/Cmd + scroll zooms; plain scroll keeps scrolling the page.
  React.useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      setZoom((z) => Math.max(0.2, Math.min(2.5, z * (e.deltaY > 0 ? 0.9 : 1.1))));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  if (nodes.length === 0) return null;

  const selectedNode = selected ? nodeById.get(selected) : null;
  const selectedHref = selectedNode?.slug ? getEntityRoute(selectedNode.entityType, selectedNode.slug) : null;

  const tipEl =
    tip &&
    typeof document !== "undefined" &&
    createPortal(
      <div
        role="tooltip"
        className="pointer-events-none fixed z-[100] max-w-sm win text-[#0b0c0c]"
        style={{ left: Math.min(tip.x + 16, window.innerWidth - 400), top: Math.min(tip.y + 16, window.innerHeight - 180) }}
      >
        <div className="win-titlebar text-sm py-1">{truncate(tip.title, 60)}</div>
        <div className="px-3 py-2 text-sm space-y-0.5 bg-[#fffff1]">
          {tip.lines.map((l, i) => (
            <div key={i}>{l}</div>
          ))}
          <div className="pt-1 text-xs text-[#505a5f]">{tip.hint}</div>
        </div>
      </div>,
      document.body,
    );

  const btn = "btn-bevel !px-2 !py-1 text-sm";

  return (
    <div className="relative" style={{ width, height }}>
      {tipEl}
      {/* Toolbar */}
      <div className="absolute left-2 top-2 z-10 flex flex-wrap items-center gap-1">
        <button type="button" className={btn} onClick={() => setZoom((z) => Math.min(2.5, z * 1.2))} aria-label="Zoom in">
          +
        </button>
        <button type="button" className={btn} onClick={() => setZoom((z) => Math.max(0.2, z / 1.2))} aria-label="Zoom out">
          −
        </button>
        <button
          type="button"
          className={btn}
          onClick={() => {
            setZoom(fitZoom);
            setPan({ x: 0, y: 0 });
          }}
        >
          Fit to view
        </button>
        {crowded && (
          <button type="button" className={btn} aria-pressed={allNames} onClick={() => setAllNames((v) => !v)}>
            {allNames ? "Hide names" : "Show all names"}
          </button>
        )}
        <span className="ml-1 text-xs text-[#505a5f] bg-white/90 px-1">
          {crowded && !allNames ? "Tap a shape to see its name · " : ""}Drag to move · Ctrl + scroll to zoom
        </span>
      </div>

      {selectedNode && (
        <div className="absolute left-2 bottom-2 z-10 win max-w-[min(26rem,calc(100%-1rem))]" aria-live="polite">
          <div className="win-titlebar text-sm py-1">
            <span className="truncate">{selectedNode.name}</span>
          </div>
          <div className="px-3 py-2 text-sm bg-[#f7f6f0] flex flex-wrap items-center gap-2">
            <span>
              {ENTITY_STYLE[selectedNode.entityType]?.label} · {recordCount.get(selectedNode.id) ?? 0} records ·
              linked to {neighbours.get(selectedNode.id)?.size ?? 0}
            </span>
            {selectedHref && (
              <Link href={selectedHref} className="link font-bold">
                Open profile
              </Link>
            )}
            {onHideNode && selectedNode.id !== centerKey && (
              <button
                type="button"
                className={btn}
                onClick={() => {
                  onHideNode(selectedNode.id);
                  setSelected(null);
                }}
              >
                Hide from map
              </button>
            )}
            <button type="button" className={btn} onClick={() => setSelected(null)}>
              Clear
            </button>
          </div>
        </div>
      )}

      <svg
        ref={svgRef}
        width={width}
        height={height}
        role="group"
        aria-label={`Connections map for ${center.name}: ${nodes.length} entities and ${groups.length} links. Use Tab to move between entities. A list view is also available.`}
        className="block cursor-grab active:cursor-grabbing touch-none select-none bg-white"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => {
          dragRef.current = null;
          setTip(null);
        }}
      >
        <defs>
          <pattern id="cg-grid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#f0efe9" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width={width} height={height} fill="url(#cg-grid)" />
        <g transform={`translate(${cx}, ${cy}) scale(${zoom})`}>
          {/* Rings as faint guides for "steps away" */}
          {[...new Set([...pos.values()].map((p) => p.depth))]
            .filter((d) => d > 0)
            .map((d) => {
              const r = [...pos.values()].find((p) => p.depth === d);
              const rr = r ? Math.hypot(r.x, r.y) : 0;
              return <circle key={d} r={rr} fill="none" stroke="#e5e4df" strokeWidth={1 / zoom} />;
            })}

          {/* Links */}
          {groups.map((g) => {
            const a = pos.get(g.a);
            const b = pos.get(g.b);
            if (!a || !b) return null;
            const active = hoverEdge === g.key || (focusId != null && (g.a === focusId || g.b === focusId));
            const dim = focusSet != null && !active;
            const w = 1.5 + Math.min(2, (g.links.length - 1) * 0.5);
            return (
              <g key={g.key}>
                <line
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={active ? LINE_ACTIVE : LINE}
                  strokeOpacity={dim ? 0.18 : 1}
                  strokeWidth={(active ? w + 1 : w) / zoom}
                  strokeDasharray={g.inferred ? `${6 / zoom} ${5 / zoom}` : undefined}
                  pointerEvents="none"
                />
                <line
                  data-edge
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke="transparent"
                  strokeWidth={16 / zoom}
                  className={onLinkClick ? "cursor-pointer" : undefined}
                  onPointerEnter={(e) => {
                    setHoverEdge(g.key);
                    showEdgeTip(g, e.clientX, e.clientY);
                  }}
                  onPointerMove={(e) => showEdgeTip(g, e.clientX, e.clientY)}
                  onPointerLeave={() => {
                    setHoverEdge(null);
                    setTip(null);
                  }}
                  onClick={() => onLinkClick?.(g.links[0])}
                />
              </g>
            );
          })}

          {/* Nodes */}
          {nodes.map((n) => {
            const p = pos.get(n.id);
            if (!p) return null;
            const isCenter = n.id === centerKey;
            const style = ENTITY_STYLE[n.entityType] ?? ENTITY_STYLE.organisation;
            const size = isCenter ? CENTER_SIZE : NODE_SIZE;
            const dim = focusSet != null && !focusSet.has(n.id);
            const isSel = selected === n.id;
            // Labels: outside the ring, reading away from the centre
            const right = Math.cos(p.angle) >= -0.01;
            const lx = isCenter ? 0 : (right ? 1 : -1) * (size + 6);
            const ly = isCenter ? size + 20 : 4;
            const anchor = isCenter ? "middle" : right ? "start" : "end";
            const label = truncate(n.name, isCenter ? 48 : LABEL_MAX);
            const labelShown = showAllLabels || isCenter || isSel || hovered === n.id || (focusSet?.has(n.id) ?? false);
            const count = recordCount.get(n.id) ?? 0;
            return (
              <g
                key={n.id}
                data-node
                transform={`translate(${p.x}, ${p.y}) scale(${1 / zoom})`}
                opacity={dim ? 0.3 : 1}
                tabIndex={0}
                role="button"
                aria-pressed={isSel}
                aria-label={`${n.name}, ${style.label}${isCenter ? " (this profile)" : ""}. ${count} record${count === 1 ? "" : "s"}.`}
                className="cursor-pointer outline-none [&:focus-visible>.cg-focus]:opacity-100"
                style={{ boxShadow: "none" }}
                onClick={() => setSelected((s) => (s === n.id ? null : n.id))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelected((s) => (s === n.id ? null : n.id));
                  } else if (e.key === "Escape") {
                    setSelected(null);
                  }
                }}
                onFocus={() => setHovered(n.id)}
                onBlur={() => setHovered(null)}
                onPointerEnter={(e) => {
                  setHovered(n.id);
                  showNodeTip(n, e.clientX, e.clientY);
                }}
                onPointerMove={(e) => showNodeTip(n, e.clientX, e.clientY)}
                onPointerLeave={() => {
                  setHovered(null);
                  setTip(null);
                }}
              >
                {/* Keyboard focus ring: yellow + black, like the rest of the site */}
                <circle className="cg-focus" r={size + 9} fill="#ffdd00" stroke={INK} strokeWidth={2} opacity={0} />
                {/* Larger invisible hit target */}
                <circle r={size + 8} fill="transparent" />
                {(isCenter || isSel) && <circle r={size + 5} fill={SURFACE} stroke={INK} strokeWidth={3} />}
                <NodeMark type={n.entityType} size={size} color={style.color} stroke={INK} strokeWidth={1.5} />
                {labelShown && <text
                  x={lx}
                  y={ly}
                  textAnchor={anchor}
                  fontSize={isCenter ? 15 : 13}
                  fontWeight={isCenter || isSel ? 700 : 400}
                  fill={INK}
                  stroke={SURFACE}
                  strokeWidth={4}
                  paintOrder="stroke"
                  strokeLinejoin="round"
                  fontFamily="Arial, Helvetica, sans-serif"
                >
                  {label}
                </text>}
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

/**
 * The same connections as a table: one row per linked pair, with every record and a link to its evidence.
 * This is the text alternative to the map.
 */
export function ConnectionsList({
  centerKey,
  nodes,
  links,
  onLinkActivate,
}: {
  centerKey: string;
  nodes: GraphNode[];
  links: LinkData[];
  onLinkActivate?: (link: LinkData) => void;
}) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const groups = groupLinks(links)
    .filter((g) => byId.has(g.a) && byId.has(g.b))
    .sort((x, y) => {
      // Pairs involving the profile first, then A–Z
      const xc = x.a === centerKey || x.b === centerKey ? 0 : 1;
      const yc = y.a === centerKey || y.b === centerKey ? 0 : 1;
      const xn = byId.get(x.a === centerKey ? x.b : x.a)!.name;
      const yn = byId.get(y.a === centerKey ? y.b : y.a)!.name;
      return xc - yc || xn.localeCompare(yn, "en-GB");
    });

  const nameCell = (id: string) => {
    const n = byId.get(id)!;
    const href = n.slug ? getEntityRoute(n.entityType, n.slug) : null;
    return (
      <span className="inline-flex items-center gap-1.5">
        <svg width="14" height="14" viewBox="-9 -9 18 18" aria-hidden="true">
          <NodeMark type={n.entityType} size={6} color={ENTITY_STYLE[n.entityType]?.color ?? "#999"} stroke={INK} strokeWidth={1} />
        </svg>
        {href ? <Link href={href} className="link">{n.name}</Link> : n.name}
        <span className="text-xs text-[#505a5f]">({ENTITY_STYLE[n.entityType]?.label})</span>
      </span>
    );
  };

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm border-collapse">
        <caption className="sr-only">Connections: each row is a pair of linked entities and the records that link them</caption>
        <thead>
          <tr className="text-left border-b-2 border-[#0b0c0c]">
            <th scope="col" className="py-2 pr-3">Linked</th>
            <th scope="col" className="py-2 pr-3">With</th>
            <th scope="col" className="py-2 pr-3">Records</th>
            <th scope="col" className="py-2">Evidence type</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => {
            const [first, second] = g.b === centerKey ? [g.b, g.a] : [g.a, g.b];
            return (
              <tr key={g.key} className="border-b border-[#b1b4b6] align-top">
                <td className="py-2 pr-3">{nameCell(first)}</td>
                <td className="py-2 pr-3">{nameCell(second)}</td>
                <td className="py-2 pr-3">
                  <ul className="space-y-1">
                    {g.links.map((l) => (
                      <li key={`${l.recordId}-${l.relationType}`}>
                        {onLinkActivate ? (
                          <button type="button" className="link text-left" onClick={() => onLinkActivate(l)}>
                            {getRelationVisual(l.relationType).friendlyLabel}
                            {l.recordDate ? ` · ${formatDate(l.recordDate)}` : ""}
                            {l.amount ? ` · ${formatMoney(l.amount)}` : ""}
                          </button>
                        ) : (
                          <span>{getRelationVisual(l.relationType).friendlyLabel}</span>
                        )}
                        <span className="block text-xs text-[#505a5f]">Source: {l.sourceName}</span>
                      </li>
                    ))}
                  </ul>
                </td>
                <td className="py-2">
                  {g.inferred ? (
                    <span className="inline-block px-2 py-0.5 text-xs font-bold bg-[#fff7bf] text-[#594d00] border border-[#e0cf5c]">Inferred</span>
                  ) : (
                    <span className="inline-block px-2 py-0.5 text-xs font-bold bg-[#cce2d8] text-[#005a30] border border-[#9fc8b4]">From an official record</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {groups.length === 0 && <p className="py-4 text-[#505a5f]">No connections to show.</p>}
    </div>
  );
}
