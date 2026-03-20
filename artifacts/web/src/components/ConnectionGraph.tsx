/**
 * Simple SVG graph - fixed radial layout, visible connection lines, no physics.
 */
import * as React from "react";
import { getEntityRoute } from "@/lib/routes";

type EntityType = "person" | "organisation" | "appg";

type Node = {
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

type LinkData = {
  source: string;
  target: string;
  relationType: string;
  label: string | null;
  recordId: number;
  recordTitle: string;
  recordDate: string | null;
  sourceId: number;
  sourceName: string;
  amount?: string | null;
};

const NODE_COLORS: Record<EntityType, string> = {
  person: "#0ea5e9",
  organisation: "#8b5cf6",
  appg: "#f59e0b",
};

const LINK_COLORS: Record<string, string> = {
  donated_to: "#14b8a6",
  received_donation_from: "#14b8a6",
  has_interest_in: "#6366f1",
  officer_of: "#64748b",
  director_of: "#64748b",
  psc_of: "#64748b",
  supports_appg: "#8b5cf6",
  sponsored_travel_for: "#f59e0b",
  lobbied_by: "#e11d48",
  associated_with: "#94a3b8",
};

function linkColor(rt: string) {
  return LINK_COLORS[rt.toLowerCase()] ?? "#94a3b8";
}

const RADIUS = 220;
const NODE_R = 16;

function computePositions(nodes: Node[], centerKey: string): Map<string, { x: number; y: number }> {
  const pos = new Map<string, { x: number; y: number }>();
  if (!centerKey || nodes.length === 0) return pos;
  const others = nodes.filter((n) => n.id !== centerKey);
  pos.set(centerKey, { x: 0, y: 0 });
  others.forEach((n, i) => {
    const angle = (i / Math.max(1, others.length)) * 2 * Math.PI - Math.PI / 2;
    pos.set(n.id, { x: Math.cos(angle) * RADIUS, y: Math.sin(angle) * RADIUS });
  });
  return pos;
}

type Props = {
  center: { entityType: EntityType; entityId: number; name: string; slug: string | null };
  nodes: Node[];
  links: LinkData[];
  width: number;
  height: number;
  onLinkClick?: (link: LinkData) => void;
};

export function ConnectionGraph({ center, nodes, links, width, height, onLinkClick }: Props) {
  const svgRef = React.useRef<SVGSVGElement>(null);
  const [pan, setPan] = React.useState({ x: 0, y: 0 });
  const [zoom, setZoom] = React.useState(0.8);
  const panDragRef = React.useRef<{ x: number; y: number } | null>(null);
  const nodeDragRef = React.useRef<{ nodeId: string; startX: number; startY: number; moved: boolean } | null>(null);
  const lastNodeClickRef = React.useRef<{ nodeId: string; wasDrag: boolean } | null>(null);

  const centerKey = `${center.entityType}:${center.entityId}`;
  const initialPositions = React.useMemo(() => computePositions(nodes, centerKey), [nodes, centerKey]);
  const [positions, setPositions] = React.useState<Map<string, { x: number; y: number }>>(new Map());

  React.useEffect(() => {
    setPositions(new Map(initialPositions));
  }, [initialPositions]);

  const cx = width / 2 + pan.x;
  const cy = height / 2 + pan.y;

  const screenToGraph = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return { x: (sx - cx) / zoom, y: (sy - cy) / zoom };
  };

  const hitTestNode = (gx: number, gy: number): string | null => {
    for (const [id, p] of positions) {
      const r = id === centerKey ? NODE_R + 8 : NODE_R + 6;
      if (Math.hypot(gx - p.x, gy - p.y) < r) return id;
    }
    return null;
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const d = e.deltaY > 0 ? 0.9 : 1.1;
    setZoom((z) => Math.max(0.3, Math.min(1.5, z * d)));
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const { x: gx, y: gy } = screenToGraph(e.clientX, e.clientY);
    const hit = hitTestNode(gx, gy);
    if (hit) {
      nodeDragRef.current = { nodeId: hit, startX: gx, startY: gy, moved: false };
    } else {
      panDragRef.current = { x: e.clientX, y: e.clientY };
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const nodeDrag = nodeDragRef.current;
    const panDrag = panDragRef.current;
    if (nodeDrag) {
      nodeDrag.moved = true;
      const { x: gx, y: gy } = screenToGraph(e.clientX, e.clientY);
      setPositions((prev) => {
        const next = new Map(prev);
        next.set(nodeDrag.nodeId, { x: gx, y: gy });
        return next;
      });
    } else if (panDrag) {
      setPan((p) => ({
        x: p.x + e.clientX - panDrag.x,
        y: p.y + e.clientY - panDrag.y,
      }));
      panDragRef.current = { x: e.clientX, y: e.clientY };
    }
  };

  const handleMouseUp = () => {
    if (nodeDragRef.current) {
      lastNodeClickRef.current = { nodeId: nodeDragRef.current.nodeId, wasDrag: nodeDragRef.current.moved };
    }
    nodeDragRef.current = null;
    panDragRef.current = null;
  };
  const handleMouseLeave = () => {
    nodeDragRef.current = null;
    panDragRef.current = null;
  };

  React.useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const prevent = (e: WheelEvent) => e.preventDefault();
    el.addEventListener("wheel", prevent, { passive: false });
    return () => el.removeEventListener("wheel", prevent);
  }, []);

  if (nodes.length === 0) return null;

  return (
    <svg
      ref={svgRef}
      width={width}
      height={height}
      className="cursor-grab active:cursor-grabbing"
      onWheel={handleWheel}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseLeave}
    >
      <g transform={`translate(${cx}, ${cy}) scale(${zoom}) translate(0,0)`}>
        {/* Links first */}
        {links.map((link) => {
          const src = positions.get(typeof link.source === "string" ? link.source : (link.source as Node).id);
          const tgt = positions.get(typeof link.target === "string" ? link.target : (link.target as Node).id);
          if (!src || !tgt) return null;
          return (
            <g
              key={`${link.source}-${link.target}-${link.recordId}`}
              onClick={(e) => {
                e.stopPropagation();
                onLinkClick?.(link);
              }}
            >
              <line
                x1={src.x}
                y1={src.y}
                x2={tgt.x}
                y2={tgt.y}
                stroke="transparent"
                strokeWidth={12}
                className="cursor-pointer"
              />
              <line
                x1={src.x}
                y1={src.y}
                x2={tgt.x}
                y2={tgt.y}
                stroke={linkColor(link.relationType)}
                strokeWidth={2}
                strokeOpacity={0.7}
                className="pointer-events-none"
              />
            </g>
          );
        })}

        {/* Nodes */}
        {nodes.map((node) => {
          const p = positions.get(node.id);
          if (!p) return null;
          const isCenter = node.id === centerKey;
          const r = isCenter ? NODE_R + 4 : NODE_R;
          const color = NODE_COLORS[node.entityType] ?? "#94a3b8";
          const href = node.slug ? getEntityRoute(node.entityType, node.slug) : null;

          return (
            <g
              key={node.id}
              transform={`translate(${p.x}, ${p.y})`}
              className="cursor-move"
              onClick={() => {
                const last = lastNodeClickRef.current;
                if (last?.nodeId === node.id && !last.wasDrag && href) {
                  window.open(href, "_blank");
                }
                lastNodeClickRef.current = null;
              }}
            >
              <circle r={r + 2} fill="white" stroke={color} strokeWidth={2} />
              <circle r={r} fill={color} fillOpacity={0.9} />
              <text
                y={r + 14}
                textAnchor="middle"
                fontSize={11}
                fill="#1e293b"
                fontWeight={isCenter ? 600 : 500}
              >
                {(node.name ?? node.id).length > 14
                  ? (node.name ?? node.id).slice(0, 12) + "…"
                  : node.name ?? node.id}
              </text>
            </g>
          );
        })}
      </g>
    </svg>
  );
}
