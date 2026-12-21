import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { ChevronRight, Loader2, Minus, Plus, RotateCcw, Undo2 } from "lucide-react";
import {
  fetchBusiestConnections,
  fetchLinksBetween,
  formatAmount,
  linkGroup,
  nodeHref,
  recordWord,
  type ConnectionLink,
  type ConnectionNode,
  type ConnectionsResponse,
} from "@/lib/connections";
import { LinkFacts, NodeMeta } from "./LinkFacts";

const MAX_DEPTH = 7;
const MAX_NODES = 150;
const FETCH = 60;

type WNode = {
  node: ConnectionNode;
  depth: number;
  parent: string | null;
  /** The link to the parent was matched by name only. */
  viaInferred: boolean;
  expanded: boolean;
  /** Names it links to that are not on the picture yet. */
  more: number;
  total: number;
};
type WState = { root: string; nodes: Record<string, WNode> };

const busyKey = (k: string) => ["connections-busy", k, FETCH];

/**
 * A web of links you can grow. The chosen name is in the middle and its busiest links are round it
 * (step 1). Choose any name to add its own links as the next ring out, up to 7 steps. Lines are also
 * drawn between any two names on the picture that have a record in common, so links across branches
 * show. Arrows show which way the record says money, a gift, support, shares or a role went.
 */
export function LinkMap({ rootKey, name }: { rootKey: string; name: string }) {
  const qc = useQueryClient();
  const wrap = React.useRef<HTMLDivElement>(null);
  const [width, setWidth] = React.useState(760);
  React.useEffect(() => {
    if (!wrap.current) return;
    const ro = new ResizeObserver((e) => setWidth(Math.max(280, Math.floor(e[0].contentRect.width))));
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);
  const phone = width < 560;
  const perOpen = phone ? 4 : 6;
  // Measured when the picture starts, so a phone gets a smaller first ring even before the first resize.
  const ringSize = () => ((wrap.current?.clientWidth ?? width) < 560 ? 8 : 14);

  const [history, setHistory] = React.useState<{ key: string; name: string }[]>([]);
  const [state, setState] = React.useState<WState | null>(null);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState<Set<string>>(new Set());
  const [error, setError] = React.useState<string | null>(null);
  const [showInferred, setShowInferred] = React.useState(true);
  const [zoom, setZoom] = React.useState(1);
  // A phone screen is too narrow for the names, so start bigger; swipe inside the picture to move around.
  React.useEffect(() => setZoom(phone ? 1.8 : 1), [phone]);
  const [announce, setAnnounce] = React.useState("");

  const getLinks = React.useCallback(
    (k: string) => qc.fetchQuery<ConnectionsResponse>({ queryKey: busyKey(k), queryFn: () => fetchBusiestConnections(k, FETCH), staleTime: 5 * 60_000 }),
    [qc],
  );

  /** Add up to n of the busiest names linked to k that are not on the picture yet. */
  const grow = React.useCallback(
    async (k: string, n: number, base?: WState) => {
      setLoading((s) => new Set(s).add(k));
      setError(null);
      try {
        const data = await getLinks(k);
        let added = 0;
        setState((prev) => {
          const st = base ?? prev;
          if (!st || !st.nodes[k]) return prev;
          const nodes = { ...st.nodes };
          const here = nodes[k];
          const room = Math.max(0, MAX_NODES - Object.keys(nodes).length);
          const fresh = data.links.filter((l) => !nodes[l.node.key] && (showInferred || !l.inferred));
          const take = fresh.slice(0, Math.min(n, room));
          for (const l of take) {
            nodes[l.node.key] = { node: l.node, depth: here.depth + 1, parent: k, viaInferred: l.inferred, expanded: false, more: 0, total: l.otherLinks + 1 };
          }
          added = take.length;
          // Names beyond the first FETCH (sorted by records) are counted but not offered here.
          const notShown = Math.max(0, data.total - data.links.length);
          nodes[k] = { ...here, expanded: true, more: fresh.length - take.length + notShown, total: data.total };
          return { ...st, nodes };
        });
        setAnnounce(added ? `Added ${added} names linked to ${data.node.name}.` : `No more names to add for ${data.node.name}.`);
      } catch {
        setError("Could not load those links. Try again.");
      } finally {
        setLoading((s) => {
          const t = new Set(s);
          t.delete(k);
          return t;
        });
      }
    },
    [getLinks, showInferred],
  );

  const start = React.useCallback(
    (key: string) => {
      const base: WState = { root: key, nodes: {} };
      setSelected(null);
      setState(null);
      getLinks(key)
        .then((d) => {
          base.nodes[key] = { node: d.node, depth: 0, parent: null, viaInferred: false, expanded: false, more: 0, total: d.total };
          setState(base);
          return grow(key, ringSize(), base);
        })
        .catch(() => setError("Could not load the links."));
    },
    [getLinks, grow],
  );

  React.useEffect(() => {
    setHistory([]);
    start(rootKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rootKey]);

  const collapse = (k: string) =>
    setState((st) => {
      if (!st) return st;
      const nodes = { ...st.nodes };
      const drop = (p: string) => {
        for (const [ck, c] of Object.entries(nodes)) if (c.parent === p) {
          drop(ck);
          delete nodes[ck];
        }
      };
      drop(k);
      nodes[k] = { ...nodes[k], expanded: false, more: 0 };
      if (selected && !nodes[selected]) setSelected(k);
      return { ...st, nodes };
    });

  const recentre = (k: string) => {
    if (!state) return;
    const root = state.nodes[state.root];
    setHistory((h) => [...h, { key: root.node.key, name: root.node.name }]);
    start(k);
  };
  const back = () => {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    start(last.key);
  };

  // Which names are drawn: hide branches that hang on a name-only link when those are switched off.
  const visible = React.useMemo(() => {
    if (!state) return [] as WNode[];
    const kids = new Map<string, WNode[]>();
    for (const n of Object.values(state.nodes)) if (n.parent) kids.set(n.parent, [...(kids.get(n.parent) ?? []), n]);
    const out: WNode[] = [];
    const walk = (k: string) => {
      const n = state.nodes[k];
      if (!n) return;
      out.push(n);
      for (const c of kids.get(k) ?? []) if (showInferred || !c.viaInferred) walk(c.node.key);
    };
    walk(state.root);
    return out;
  }, [state, showInferred]);

  const keys = React.useMemo(() => visible.map((n) => n.node.key).sort(), [visible]);
  const between = useQuery({
    queryKey: ["connections-between", keys.join(",")],
    queryFn: () => fetchLinksBetween(keys),
    enabled: keys.length > 1,
    staleTime: 5 * 60_000,
    placeholderData: (p) => p,
  });

  const edges = React.useMemo(() => {
    if (!state) return [];
    const on = new Set(keys);
    return (between.data?.links ?? [])
      .filter((e) => on.has(e.from) && on.has(e.to) && (showInferred || !e.link.inferred))
      .map((e) => {
        const a = state.nodes[e.from];
        const b = state.nodes[e.to];
        const tree = a?.parent === e.to || b?.parent === e.from;
        return { ...e, tree };
      });
  }, [between.data, keys, state, showInferred]);

  if (error && !state) return <p className="mb-4 text-sm text-[#942514]" role="alert">{error}</p>;

  return (
    <div ref={wrap} className="mb-5 min-w-0">
      {!state ? (
        <p className="flex items-center gap-2 text-sm text-[#505a5f]" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading the web of links…
        </p>
      ) : state.nodes[state.root].total === 0 ? null : (
        <Web
          state={state}
          visible={visible}
          edges={edges}
          width={width}
          phone={phone}
          zoom={zoom}
          selected={selected}
          loading={loading}
          onChoose={(k) => {
            setSelected(k);
            const n = state.nodes[k];
            if (n && !n.expanded && n.depth < MAX_DEPTH && n.total > 1) grow(k, perOpen);
          }}
          onFit={() => setZoom(1)}
          controls={
            <Controls
              visible={visible}
              edgesAcross={edges.filter((e) => !e.tree).length}
              zoom={zoom}
              setZoom={setZoom}
              showInferred={showInferred}
              setShowInferred={setShowInferred}
              history={history}
              onBack={back}
              onRestart={() => start(state.root)}
              onNextStep={(d) => {
                const todo = visible.filter((n) => n.depth === d && !n.expanded && n.total > 1).slice(0, 20);
                todo.forEach((n) => grow(n.node.key, 3));
              }}
              busy={loading.size > 0}
            />
          }
          panel={
            selected && state.nodes[selected] ? (
              <Panel
                state={state}
                k={selected}
                edges={edges}
                loading={loading.has(selected)}
                onMore={() => grow(selected, perOpen)}
                onOpen={() => grow(selected, perOpen)}
                onClose={() => collapse(selected)}
                onRecentre={() => recentre(selected)}
                onSelect={setSelected}
              />
            ) : null
          }
        />
      )}
      {error && state && <p className="mt-2 text-sm text-[#942514]" role="alert">{error}</p>}
      <p className="sr-only" aria-live="polite">{announce}</p>
    </div>
  );
}

type Edge = { from: string; to: string; link: ConnectionLink; tree: boolean };

function Controls(props: {
  visible: WNode[];
  edgesAcross: number;
  zoom: number;
  setZoom: (z: number) => void;
  showInferred: boolean;
  setShowInferred: (v: boolean) => void;
  history: { key: string; name: string }[];
  onBack: () => void;
  onRestart: () => void;
  onNextStep: (depth: number) => void;
  busy: boolean;
}) {
  const perStep = new Map<number, number>();
  for (const n of props.visible) if (n.depth > 0) perStep.set(n.depth, (perStep.get(n.depth) ?? 0) + 1);
  const deepest = Math.max(0, ...perStep.keys());
  const canNext = deepest > 0 && deepest < MAX_DEPTH && props.visible.some((n) => n.depth === deepest && !n.expanded && n.total > 1);
  return (
    <div className="mb-2 space-y-2">
      <p className="text-sm text-[#0b0c0c]">
        <span className="font-bold">On the picture: </span>
        {[...perStep.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([d, c]) => `step ${d}: ${c} ${c === 1 ? "name" : "names"}`)
          .join(" · ")}
        {props.edgesAcross > 0 && ` · ${props.edgesAcross} ${props.edgesAcross === 1 ? "link" : "links"} across branches`}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {canNext && (
          <button type="button" className="btn-bevel !py-1 text-sm" disabled={props.busy} onClick={() => props.onNextStep(deepest)}>
            <Plus className="h-4 w-4" aria-hidden="true" /> Add step {deepest + 1} for the names on step {deepest}
          </button>
        )}
        <button type="button" className="btn-bevel !py-1 text-sm" onClick={() => props.setZoom(Math.min(4, props.zoom * 1.4))}>
          <Plus className="h-4 w-4" aria-hidden="true" /> Bigger
        </button>
        <button type="button" className="btn-bevel !py-1 text-sm" onClick={() => props.setZoom(Math.max(1, props.zoom / 1.4))} disabled={props.zoom <= 1}>
          <Minus className="h-4 w-4" aria-hidden="true" /> Smaller
        </button>
        <button type="button" className="btn-bevel !py-1 text-sm" onClick={props.onRestart}>
          <RotateCcw className="h-4 w-4" aria-hidden="true" /> Start again
        </button>
        {props.history.length > 0 && (
          <button type="button" className="btn-bevel !py-1 text-sm" onClick={props.onBack}>
            <Undo2 className="h-4 w-4" aria-hidden="true" /> Back to {props.history[props.history.length - 1].name}
          </button>
        )}
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input type="checkbox" className="h-5 w-5" checked={props.showInferred} onChange={(e) => props.setShowInferred(e.target.checked)} />
          Show links matched by name only (dashed)
        </label>
      </div>
    </div>
  );
}

function Web({
  state,
  visible,
  edges,
  width,
  phone,
  zoom,
  selected,
  loading,
  onChoose,
  onFit,
  controls,
  panel,
}: {
  state: WState;
  visible: WNode[];
  edges: Edge[];
  width: number;
  phone: boolean;
  zoom: number;
  selected: string | null;
  loading: Set<string>;
  onChoose: (k: string) => void;
  onFit: () => void;
  controls: React.ReactNode;
  panel: React.ReactNode;
}) {
  const [split, setSplit] = React.useState(false);
  const [hover, setHover] = React.useState<string | null>(null);
  const [tilt, setTilt] = React.useState(0);
  const [spin, setSpin] = React.useState(0);
  const MAX_TILT = 1.05;
  const drag = React.useRef<{ x: number; y: number; tilt: number; spin: number; moved: boolean; id: number } | null>(null);
  const dragged = React.useRef(false);
  const anim = React.useRef(0);
  const animateTo = (t: number, sp: number) => {
    cancelAnimationFrame(anim.current);
    const t0 = tilt;
    const s0 = spin;
    const start = performance.now();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const step = (now: number) => {
      const f = reduce ? 1 : Math.min(1, (now - start) / 450);
      const e = f * (2 - f);
      setTilt(t0 + (t - t0) * e);
      setSpin(s0 + (sp - s0) * e);
      if (f < 1) anim.current = requestAnimationFrame(step);
    };
    anim.current = requestAnimationFrame(step);
  };
  React.useEffect(() => () => cancelAnimationFrame(anim.current), []);
  // Radial tree: each name gets a slice of the circle in proportion to how many names hang off it.
  const kids = new Map<string, WNode[]>();
  for (const n of visible) if (n.parent) kids.set(n.parent, [...(kids.get(n.parent) ?? []), n]);
  for (const list of kids.values()) list.sort((a, b) => a.node.name.localeCompare(b.node.name));
  const weight = new Map<string, number>();
  const w = (k: string): number => {
    const c = kids.get(k) ?? [];
    const v = c.length ? c.reduce((s, x) => s + w(x.node.key), 0) : 1;
    weight.set(k, v);
    return v;
  };
  w(state.root);
  const R1 = phone ? 120 : 190;
  const RS = phone ? 110 : 160;
  const layerGap = RS * 1.1;
  const radius = (d: number) => (d === 0 ? 0 : R1 + (d - 1) * RS);

  // Groups: names that link to each other without going through the middle name. Each step-1 name
  // starts its own group with everything opened from it; two groups join when a record links them.
  const groups = React.useMemo(() => groupBranches(state, visible, edges), [state, visible, edges]);
  const grouped = split && groups.length > 1;

  // Cone: each step is a ring lower down. Tilt 0 looks straight down (flat); more tilt shows the layers
  // as a cone with the middle name at the top. Spin turns it round (each group cone turns on its own tip).
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);
  const project = (x: number, y: number, z: number) => {
    const xr = x * Math.cos(spin) - y * Math.sin(spin);
    const yr = x * Math.sin(spin) + y * Math.cos(spin);
    return { x: xr, y: yr * cos + z * sin };
  };

  // Where each name sits before turning: x, y on its ring, z its layer; ox, oy the tip of its cone.
  type Flat = { x: number; y: number; z: number; ox: number; oy: number };
  const flat = new Map<string, Flat>();
  const rings: { ox: number; oy: number; d: number; r: number }[] = [];
  const coneLabels: { ox: number; oy: number; r: number; depth: number; text: string }[] = [];
  const place = (k: string, a0: number, a1: number, d: number, rad: (d: number) => number, ox: number, oy: number) => {
    const a = (a0 + a1) / 2;
    flat.set(k, d === 0 ? { x: 0, y: 0, z: 0, ox, oy } : { x: Math.cos(a) * rad(d), y: Math.sin(a) * rad(d), z: d * layerGap, ox, oy });
    const c = kids.get(k) ?? [];
    const total = weight.get(k) ?? 1;
    let s = a0;
    // Half of the slice is shared out evenly and half by size, so one busy branch does not squeeze the rest.
    for (const x of c) {
      const span = (a1 - a0) * (0.5 / c.length + (0.5 * (weight.get(x.node.key) ?? 1)) / total);
      place(x.node.key, s, s + span, d + 1, rad, ox, oy);
      s += span;
    }
  };
  let coneTop = 0;
  if (!grouped) {
    place(state.root, -Math.PI / 2, (3 * Math.PI) / 2, 0, radius, 0, 0);
    for (const d of new Set(visible.map((n) => n.depth))) if (d > 0) rings.push({ ox: 0, oy: 0, d, r: radius(d) });
  } else {
    // One cone per group, sized by how many names it holds. A group with one top name has it at the
    // tip; otherwise the tip is empty and the group's top names make the first ring. Cones sit side by
    // side in rows, with the middle name above them all.
    const deepestOf = (k: string): number => Math.max(0, ...(kids.get(k) ?? []).map((c) => 1 + deepestOf(c.node.key)));
    const RG1 = phone ? 70 : 100;
    const RGS = phone ? 80 : 110;
    const sizes = groups.map((g, i) => {
      const single = g.tops.length === 1;
      const depth = Math.max(...g.tops.map((t) => deepestOf(t))) + (single ? 0 : 1);
      const scale = Math.min(2.4, Math.max(0.55, Math.sqrt(g.keys.length) / 3));
      const rad = (d: number) => (d === 0 ? 0 : scale * (RG1 + (d - 1) * RGS));
      const r = Math.max(rad(depth), 45);
      const text = g.other ? `Not linked to each other (${g.keys.length})` : `Group ${i + 1} (${g.keys.length} ${g.keys.length === 1 ? "name" : "names"})`;
      return { g, single, depth, rad, r, text, h: r * cos + depth * layerGap * sin };
    });
    const gap = phone ? 170 : 230; // room for name labels between cones
    const rowMax = phone ? 420 : 1500;
    const rows: (typeof sizes)[] = [];
    let used = 0;
    for (const x of sizes) {
      if (!rows.length || (used + 2 * x.r > rowMax && rows[rows.length - 1]!.length > 0)) {
        rows.push([]);
        used = 0;
      }
      rows[rows.length - 1]!.push(x);
      used += 2 * x.r + gap;
    }
    let oy = 0;
    rows.forEach((row, ri) => {
      const top = Math.max(...row.map((x) => x.r * cos));
      if (ri === 0) coneTop = -top - (phone ? 70 : 110);
      else oy += top;
      const totalW = row.reduce((t, x) => t + 2 * x.r, 0) + gap * (row.length - 1);
      let cursor = -totalW / 2;
      for (const x of row) {
        const ox = cursor + x.r;
        cursor += 2 * x.r + gap;
        if (x.single) place(x.g.tops[0]!, -Math.PI / 2, (3 * Math.PI) / 2, 0, x.rad, ox, oy);
        else {
          const total = x.g.tops.reduce((t, k) => t + (weight.get(k) ?? 1), 0);
          let s0 = -Math.PI / 2;
          for (const t of x.g.tops) {
            const span = 2 * Math.PI * (0.5 / x.g.tops.length + (0.5 * (weight.get(t) ?? 1)) / total);
            place(t, s0, s0 + span, 1, x.rad, ox, oy);
            s0 += span;
          }
        }
        for (let d = 1; d <= x.depth; d++) rings.push({ ox, oy, d, r: x.rad(d) });
        coneLabels.push({ ox, oy, r: x.r, depth: x.depth, text: x.text });
      }
      oy += Math.max(...row.map((x) => x.h)) + (phone ? 90 : 120);
    });
  }
  const pos = new Map<string, { x: number; y: number; right: boolean }>();
  for (const [key, f] of flat) {
    const q = project(f.x, f.y, f.z);
    pos.set(key, { x: q.x + f.ox, y: q.y + f.oy, right: q.x >= -0.01 });
  }
  // With groups, the middle name sits above all the cones.
  if (grouped) pos.set(state.root, { x: 0, y: coneTop, right: true });
  const turned = tilt > 0.001 || Math.abs(spin) > 0.001;
  // Fingers turn the picture when it fits the screen or is in cone view; otherwise they move around it.
  const canTouchTurn = zoom <= 1 || tilt > 0.05;

  // Fit the picture to where the names are, leaving room for labels at the sides.
  const fontPx = phone ? 11 : 12;
  const chars = phone ? 12 : 24;
  // A phone has little width to spare, so it keeps only a little room at the sides; labels that would not fit are left off.
  const labelPx = phone ? 34 : Math.round(chars * fontPx * 0.58) + 14;
  const padPx = 24;
  const xs = [...pos.values()].map((p) => p.x);
  const ys = [...pos.values()].map((p) => p.y);
  // While tilted or spun, fit the whole cone so the picture does not jump about as it turns.
  const maxDepth = Math.max(...visible.map((n) => n.depth));
  const rMax = Math.max(radius(maxDepth), R1 * 0.6);
  let minX: number, maxX: number, minY: number, maxY: number;
  if (grouped) {
    minX = Math.min(...rings.map((r) => r.ox - r.r), ...coneLabels.map((c) => c.ox - c.r));
    maxX = Math.max(...rings.map((r) => r.ox + r.r), ...coneLabels.map((c) => c.ox + c.r));
    minY = coneTop - 20;
    maxY = Math.max(...rings.map((r) => r.oy + r.r * cos + r.d * layerGap * sin), ...coneLabels.map((c) => c.oy + c.r * cos + c.depth * layerGap * sin)) + 50;
  } else {
    minX = turned ? -rMax : Math.min(...xs, -R1 * 0.6);
    maxX = turned ? rMax : Math.max(...xs, R1 * 0.6);
    minY = turned ? -rMax * cos : Math.min(...ys, -R1 * 0.6);
    maxY = turned ? rMax * cos + maxDepth * layerGap * sin : Math.max(...ys, R1 * 0.6);
  }
  const shownW = Math.round(Math.max(260, width - 30) * zoom);
  const usable = Math.max(shownW * 0.35, shownW - 2 * labelPx);
  const k = (maxX - minX) / usable; // viewBox units per screen pixel, so text and dots stay the same size on screen
  const vbX = minX - labelPx * k;
  const vbW = shownW * k;
  const vbY = minY - padPx * k;
  const vbH = maxY - minY + 2 * padPx * k;
  const shownH = Math.round(vbH / k);
  const font = fontPx * k;
  const dot = 8 * k;

  // Keep the middle name in view when the picture starts or its size changes.
  const scroller = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollLeft = Math.max(0, -vbX / k - el.clientWidth / 2);
    el.scrollTop = Math.max(0, -vbY / k - el.clientHeight / 2);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.root, zoom]);
  const touching = (e: Edge) => selected && (e.from === selected || e.to === selected);
  const pathBack = new Set<string>();
  for (let c: string | null = selected; c; c = state.nodes[c]?.parent ?? null) pathBack.add(c);
  const nearSelected = new Set<string>();
  for (const e of edges) if (touching(e)) nearSelected.add(e.from === selected ? e.to : e.from);

  // Labels: the most useful first (middle, chosen name and its way back, its links, step 1, opened names),
  // and a label is left off when it would sit on top of one already placed. Every name is in the list below.
  const cutName = (n: WNode) => (n.node.name.length > chars ? n.node.name.slice(0, chars - 1) : n.node.name);
  const labelOf = (n: WNode) => (n.node.name.length > chars ? `${cutName(n)}…` : n.node.name);
  const rank = (n: WNode) =>
    n.depth === 0 ? 0 : n.node.key === selected || n.node.key === hover ? 1 : pathBack.has(n.node.key) ? 2 : nearSelected.has(n.node.key) ? 3 : n.depth === 1 ? 4 : n.expanded ? 5 : 6 + n.depth;
  const boxes: { x0: number; x1: number; y0: number; y1: number }[] = [];
  const labelled = new Set<string>();
  // Which side each label sits, and where the middle name's label is centred (moved in if it would run off).
  const side = new Map<string, boolean>();
  let rootLabelX = 0;
  const vbRight = vbX + vbW;
  const fits = (b: { x0: number; x1: number }) => b.x0 >= vbX && b.x1 <= vbRight;
  for (const n of [...visible].sort((a, b) => rank(a) - rank(b) || a.depth - b.depth)) {
    const p = pos.get(n.node.key)!;
    const w = labelOf(n).length * fontPx * 0.58 * k;
    const h = fontPx * 1.25 * k;
    const r = (n.depth === 0 ? 1.8 : 1) * dot;
    const must = rank(n) <= 1;
    const box = (right: boolean) =>
      right
        ? { x0: p.x + r + 4 * k, x1: p.x + r + 4 * k + w, y0: p.y - h / 2, y1: p.y + h / 2 }
        : { x0: p.x - r - 4 * k - w, x1: p.x - r - 4 * k, y0: p.y - h / 2, y1: p.y + h / 2 };
    let b: { x0: number; x1: number; y0: number; y1: number };
    if (n.depth === 0) {
      rootLabelX = Math.min(Math.max(p.x, vbX + w / 2), vbRight - w / 2);
      b = { x0: rootLabelX - w / 2, x1: rootLabelX + w / 2, y0: p.y + r, y1: p.y + r + h * 1.3 };
    } else {
      let right = p.right;
      b = box(right);
      if (!fits(b) && fits(box(!right))) {
        right = !right;
        b = box(right);
      }
      side.set(n.node.key, right);
    }
    if (must || (fits(b) && !boxes.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0))) {
      boxes.push(b);
      labelled.add(n.node.key);
    }
  }

  return (
    <figure className="min-w-0 border border-[#b1b4b6] bg-white p-3">
      {controls}
      <div className="mb-2 flex flex-wrap items-center gap-2" role="group" aria-label="Turn the picture">
        <button type="button" className="btn-bevel !py-1 text-sm" aria-pressed={tilt > 0.05} onClick={() => {
            if (tilt <= 0.05 && phone) onFit();
            animateTo(tilt > 0.05 ? 0 : 0.85, tilt > 0.05 ? 0 : spin);
          }}>
          {tilt > 0.05 ? "Flat view" : "Cone view (layers)"}
        </button>
        <button
          type="button"
          className="btn-bevel !py-1 text-sm"
          aria-pressed={split}
          disabled={!split && groups.length < 2}
          title={groups.length < 2 ? "Open more names first: there is only one group so far" : undefined}
          onClick={() => {
            const next = !split;
            setSplit(next);
            if (next && tilt <= 0.05) animateTo(0.85, 0);
            if (next) onFit();
          }}
        >
          {split ? "One web" : `Groups (${groups.length} ${groups.length === 1 ? "cone" : "cones"})`}
        </button>
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          Tilt
          <input
            type="range"
            min={0}
            max={MAX_TILT}
            step={0.05}
            value={tilt}
            onChange={(e) => setTilt(Number(e.target.value))}
            aria-valuetext={tilt < 0.05 ? "flat" : `${Math.round((tilt / MAX_TILT) * 100)}% tilted`}
            className="w-28"
          />
        </label>
        <button type="button" className="btn-bevel !py-1 text-sm" onClick={() => animateTo(tilt, spin - Math.PI / 6)}>
          Turn left
        </button>
        <button type="button" className="btn-bevel !py-1 text-sm" onClick={() => animateTo(tilt, spin + Math.PI / 6)}>
          Turn right
        </button>
        <span className="text-xs text-[#505a5f]">
          {canTouchTurn ? "Or drag the picture: up and down to tilt, left and right to turn." : "Use the slider and buttons to turn it, or drag with a mouse."}
        </span>
      </div>
      {grouped && (
        <div className="mb-2 text-sm">
          <p>
            Each cone is a group of names that are linked to each other by records without going through {state.nodes[state.root].node.name}, which sits above
            them. Being in a group only shows that those records exist.
          </p>
          <ol className="mt-1 list-decimal pl-5">
            {groups.map((g, i) => (
              <li key={i}>
                {g.other ? "Not linked to each other: " : `Group ${i + 1}: `}
                {g.keys
                  .slice(0, 6)
                  .map((k) => state.nodes[k]?.node.name)
                  .filter(Boolean)
                  .join(", ")}
                {g.keys.length > 6 ? ` and ${g.keys.length - 6} more` : ""}
              </li>
            ))}
          </ol>
        </div>
      )}
      <div ref={scroller} className="max-h-[80vh] overflow-auto border border-[#e5e6e7]" tabIndex={zoom > 1 ? 0 : undefined} aria-label={zoom > 1 ? "Picture, scroll to move around" : undefined}>
        <svg
          width={shownW}
          height={shownH}
          viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
          role="group"
          aria-label={`Web of links from ${state.nodes[state.root].node.name}: ${visible.length} names. Each name can be chosen. They are also listed below.`}
          className="block select-none"
          style={{ touchAction: canTouchTurn ? "none" : "auto", cursor: drag.current?.moved ? "grabbing" : "grab" }}
          onPointerDown={(e) => {
            if (!canTouchTurn && e.pointerType !== "mouse") return;
            cancelAnimationFrame(anim.current);
            drag.current = { x: e.clientX, y: e.clientY, tilt, spin, moved: false, id: e.pointerId };
            dragged.current = false;
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d || d.id !== e.pointerId) return;
            const dx = e.clientX - d.x;
            const dy = e.clientY - d.y;
            if (!d.moved && Math.hypot(dx, dy) < 6) return;
            if (!d.moved) {
              d.moved = true;
              (e.currentTarget as Element).setPointerCapture(e.pointerId);
            }
            setSpin(d.spin + dx * 0.008);
            setTilt(Math.max(0, Math.min(MAX_TILT, d.tilt + dy * 0.006)));
          }}
          onPointerUp={() => {
            dragged.current = !!drag.current?.moved;
            drag.current = null;
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
          onClickCapture={(e) => {
            // A drag that ends on a name is not a choice of that name.
            if (dragged.current) {
              e.stopPropagation();
              dragged.current = false;
            }
          }}
        >
          <defs>
            {(["tree", "across", "on"] as const).map((t) => (
              <marker key={t} id={`web-arrow-${t}`} viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth={12 * k} markerHeight={12 * k} orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill={t === "tree" ? "#1d70b8" : t === "across" ? "#6a4ce2" : "#0b0c0c"} />
              </marker>
            ))}
          </defs>
          {rings.map((r) => (
            <ellipse key={`${r.ox}:${r.oy}:${r.d}`} cx={r.ox} cy={r.oy + r.d * layerGap * sin} rx={r.r} ry={r.r * cos} fill="none" stroke={turned ? "#d0d2d3" : "#e5e6e7"} strokeWidth={k} />
          ))}
          {coneLabels.map((c) => (
            <text
              key={`label:${c.ox}:${c.oy}`}
              x={c.ox}
              y={c.oy + c.r * cos + c.depth * layerGap * sin + font * 2}
              textAnchor="middle"
              fontSize={font}
              fontWeight={700}
              fill="#505a5f"
              aria-hidden="true"
            >
              {c.text}
            </text>
          ))}
          {edges.map((e) => {
            const a = pos.get(e.from);
            const b = pos.get(e.to);
            if (!a || !b) return null;
            const g = linkGroup(e.link); // from the "from" name's side
            const on = touching(e);
            const dim = selected && !on;
            const faint = !selected && !e.tree;
            // Arrow from giver to receiver: "in" means the "to" name gave to the "from" name.
            const [p, q] = g === "in" ? [b, a] : [a, b];
            const dx = q.x - p.x;
            const dy = q.y - p.y;
            const len = Math.hypot(dx, dy) || 1;
            const gap = dot + 3 * k;
            const sx = p.x + (dx / len) * gap;
            const sy = p.y + (dy / len) * gap;
            const ex = q.x - (dx / len) * gap;
            const ey = q.y - (dy / len) * gap;
            const colour = on ? "#0b0c0c" : e.tree ? "#1d70b8" : "#6a4ce2";
            const marker = on ? "on" : e.tree ? "tree" : "across";
            // Links across branches bend toward the middle so they are not mistaken for the branches.
            const fa = flat.get(e.from);
            const fb = flat.get(e.to);
            const sameCone = fa && fb && fa.ox === fb.ox && fa.oy === fb.oy;
            const c0 = sameCone ? project(((fa.x + fb.x) / 2) * 0.55, ((fa.y + fb.y) / 2) * 0.55, (fa.z + fb.z) / 2) : null;
            const c = c0 ? { x: c0.x + fa!.ox, y: c0.y + fa!.oy } : null;
            const d = e.tree || !c ? `M${sx},${sy} L${ex},${ey}` : `M${sx},${sy} Q${c.x},${c.y} ${ex},${ey}`;
            const width = (1.25 + Math.min(3, Math.log10(1 + e.link.recordCount) * 1.5)) * k * (on ? 1.6 : 1);
            return (
              <path
                key={`${e.from}|${e.to}`}
                d={d}
                fill="none"
                stroke={colour}
                strokeOpacity={dim ? 0.12 : faint ? 0.4 : 0.9}
                strokeWidth={width}
                strokeDasharray={e.link.inferred ? `${6 * k} ${4 * k}` : undefined}
                markerEnd={g === "none" ? undefined : `url(#web-arrow-${marker})`}
                markerStart={g === "both" ? `url(#web-arrow-${marker})` : undefined}
              />
            );
          })}
          {/* Names nearer the front (lower on screen) are drawn last, so they sit on top. */}
          {[...visible].sort((x, y) => pos.get(x.node.key)!.y - pos.get(y.node.key)!.y).map((n) => {
            const p = pos.get(n.node.key)!;
            const isRoot = n.depth === 0;
            const right = side.get(n.node.key) ?? p.right;
            const sel = selected === n.node.key;
            const onPath = pathBack.has(n.node.key);
            const busy = loading.has(n.node.key);
            const canOpen = !n.expanded && n.depth < MAX_DEPTH && n.total > 1;
            const label = labelOf(n);
            const showLabel = labelled.has(n.node.key);
            const r = isRoot ? dot * 1.8 : dot;
            const desc = `${n.node.name}, ${isRoot ? "in the middle" : `step ${n.depth}`}. ${n.total} ${n.total === 1 ? "link" : "links"} in all.${
              canOpen ? " Choose to add its links to the picture." : n.expanded ? " Its links are on the picture." : ""
            }`;
            return (
              <g
                key={n.node.key}
                role="button"
                tabIndex={0}
                aria-pressed={sel}
                className="cursor-pointer outline-none"
                onClick={() => onChoose(n.node.key)}
                onMouseEnter={() => setHover(n.node.key)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(n.node.key)}
                onBlur={() => setHover(null)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onChoose(n.node.key);
                  }
                }}
                opacity={selected && !onPath && !sel && !edges.some((e) => touching(e) && (e.from === n.node.key || e.to === n.node.key)) ? 0.45 : 1}
              >
                <title>{desc}</title>
                {/* The name read out; the label drawn below is the same name, cut short when long. */}
                <text className="sr-only" pointerEvents="none" x={p.x} y={p.y} fontSize={0.01} fill="transparent">{desc}</text>
                {/* Larger invisible target for fingers. */}
                <circle cx={p.x} cy={p.y} r={Math.max(r, (phone ? 13 : 16) * k)} fill="transparent" />
                {sel && <circle cx={p.x} cy={p.y} r={r + 5 * k} fill="#ffdd00" />}
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={r}
                  fill={isRoot ? "#0b0c0c" : n.expanded ? "#1d70b8" : "#ffffff"}
                  stroke={isRoot ? "#0b0c0c" : "#1d70b8"}
                  strokeWidth={2.5 * k}
                  strokeDasharray={n.viaInferred ? `${4 * k} ${3 * k}` : undefined}
                />
                {canOpen && !busy && (
                  <path d={`M${p.x - 4 * k},${p.y} H${p.x + 4 * k} M${p.x},${p.y - 4 * k} V${p.y + 4 * k}`} stroke="#1d70b8" strokeWidth={2 * k} />
                )}
                {busy && <circle cx={p.x} cy={p.y} r={r * 0.45} fill="#1d70b8" className="animate-pulse" />}
                {showLabel && <text
                  x={isRoot ? rootLabelX : p.x + (right ? r + 5 * k : -(r + 5 * k))}
                  y={isRoot ? p.y + r + font * 1.3 : p.y + font * 0.35}
                  textAnchor={isRoot ? "middle" : right ? "start" : "end"}
                  fontSize={isRoot ? font * 1.1 : font}
                  fontWeight={sel || isRoot ? 700 : 400}
                  fill="#0b0c0c"
                  stroke="#ffffff"
                  strokeWidth={3 * k}
                  paintOrder="stroke"
                  aria-hidden="true"
                >
                  {cutName(n)}
                  {label !== n.node.name && <tspan aria-hidden="true">…</tspan>}
                </text>}
              </g>
            );
          })}
        </svg>
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-label="Key">
        <li className="flex items-center gap-1.5">
          <svg width="30" height="10" aria-hidden="true">
            <line x1="1" y1="5" x2="29" y2="5" stroke="#1d70b8" strokeWidth="3" />
          </svg>
          Link to the name it was opened from (straight)
        </li>
        <li className="flex items-center gap-1.5">
          <svg width="30" height="12" aria-hidden="true">
            <path d="M1,10 Q15,0 29,10" fill="none" stroke="#6a4ce2" strokeWidth="3" />
          </svg>
          Link across branches (curved)
        </li>
        <li className="flex items-center gap-1.5">
          <svg width="30" height="10" aria-hidden="true">
            <line x1="1" y1="5" x2="29" y2="5" stroke="#505a5f" strokeWidth="3" strokeDasharray="6 4" />
          </svg>
          Matched by name only (inferred)
        </li>
        <li className="flex items-center gap-1.5">
          <svg width="18" height="18" aria-hidden="true">
            <circle cx="9" cy="9" r="7" fill="#fff" stroke="#1d70b8" strokeWidth="2.5" />
            <path d="M5,9 H13 M9,5 V13" stroke="#1d70b8" strokeWidth="2" />
          </svg>
          Choose to add its links
        </li>
        <li className="flex items-center gap-1.5">
          <svg width="18" height="18" aria-hidden="true">
            <circle cx="9" cy="9" r="7" fill="#1d70b8" stroke="#1d70b8" strokeWidth="2.5" />
          </svg>
          Its links are shown
        </li>
      </ul>
      <figcaption className="mt-1 text-xs text-[#505a5f]">
        Each ring is one more step from the middle, up to {MAX_DEPTH}. Arrows show which way the published record says money, a gift, support,
        shares or a role went. Thicker lines mean more records. Each name shows the links with the most records first; the rest are in the
        list below. A link shows that a record exists; it does not suggest that one thing caused another, or any wrongdoing.
      </figcaption>
      {panel}
      <NameList state={state} visible={visible} onChoose={onChoose} selected={selected} />
    </figure>
  );
}

function Panel({
  state,
  k,
  edges,
  loading,
  onMore,
  onOpen,
  onClose,
  onRecentre,
  onSelect,
}: {
  state: WState;
  k: string;
  edges: Edge[];
  loading: boolean;
  onMore: () => void;
  onOpen: () => void;
  onClose: () => void;
  onRecentre: () => void;
  onSelect: (k: string) => void;
}) {
  const n = state.nodes[k];
  const chain: WNode[] = [];
  for (let c: string | null = k; c; c = state.nodes[c]?.parent ?? null) chain.unshift(state.nodes[c]);
  const mine = edges.filter((e) => e.from === k || e.to === k);
  const href = nodeHref(n.node);
  const canOpen = !n.expanded && n.depth < MAX_DEPTH && n.total > 1;
  return (
    <section aria-labelledby="web-panel-title" className="mt-4 border-l-4 border-[#1d70b8] bg-[#f8f8f8] p-3">
      <h3 id="web-panel-title" className="text-lg font-bold break-words">
        {n.node.name}
      </h3>
      <p className="text-sm">
        <NodeMeta node={n.node} />
        <span className="text-xs text-[#505a5f]">
          {" "}
          · {n.depth === 0 ? "in the middle" : `step ${n.depth} from ${state.nodes[state.root].node.name}`} · {n.total}{" "}
          {n.total === 1 ? "link" : "links"} in all
        </span>
      </p>
      {chain.length > 1 && (
        <nav aria-label="The way back to the middle" className="mt-2 text-sm">
          <span className="font-bold">Way back: </span>
          {chain.map((c, i) => (
            <span key={c.node.key}>
              {i > 0 && <ChevronRight className="mx-0.5 inline h-4 w-4 text-[#505a5f]" aria-hidden="true" />}
              {c.node.key === k ? (
                <span className="font-bold">{c.node.name}</span>
              ) : (
                <button type="button" className="link underline" onClick={() => onSelect(c.node.key)}>
                  {c.node.name}
                </button>
              )}
            </span>
          ))}
        </nav>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {canOpen && (
          <button type="button" className="btn-bevel !py-1 text-sm" onClick={onOpen} disabled={loading}>
            <Plus className="h-4 w-4" aria-hidden="true" /> Add its links (step {n.depth + 1})
          </button>
        )}
        {n.expanded && n.more > 0 && n.depth < MAX_DEPTH && (
          <button type="button" className="btn-bevel !py-1 text-sm" onClick={onMore} disabled={loading}>
            <Plus className="h-4 w-4" aria-hidden="true" /> Add more of its links ({n.more} not shown)
          </button>
        )}
        {n.expanded && n.depth > 0 && (
          <button type="button" className="btn-bevel !py-1 text-sm" onClick={onClose}>
            <Minus className="h-4 w-4" aria-hidden="true" /> Take its links off
          </button>
        )}
        {n.depth > 0 && (
          <button type="button" className="btn-bevel !py-1 text-sm" onClick={onRecentre}>
            Start the web from {n.node.name}
          </button>
        )}
        {href && (
          <Link href={href} className="btn-bevel !py-1 text-sm">
            Open the page
          </Link>
        )}
        {loading && <Loader2 className="h-5 w-5 animate-spin self-center text-[#505a5f]" aria-label="Loading" />}
      </div>
      {mine.length > 0 && (
        <div className="mt-3">
          <p className="text-sm font-bold">Its links on this picture ({mine.length})</p>
          <ul className="mt-1 space-y-1">
            {mine
              .map((e) => ({ e, other: state.nodes[e.from === k ? e.to : e.from] }))
              .filter((x) => x.other)
              .sort((a, b) => Number(b.e.tree) - Number(a.e.tree) || a.other.node.name.localeCompare(b.other.node.name))
              .map(({ e, other }) => {
                const from = state.nodes[e.from].node;
                const to = state.nodes[e.to].node;
                const amt = formatAmount(e.link.amount);
                return (
                  <li key={other.node.key}>
                    <details className="border border-[#b1b4b6] bg-white">
                      <summary className="cursor-pointer p-2 text-sm min-h-[44px]">
                        <span className="font-bold">{other.node.name}</span>
                        <span className="text-[#505a5f]">
                          {" "}
                          · {e.tree ? "on its branch" : "across branches"} · {recordWord(e.link.recordCount)}
                          {amt ? ` · ${amt} stated` : ""}
                          {e.link.inferred ? " · inferred (name match only)" : ""}
                        </span>
                      </summary>
                      <div className="border-t border-[#b1b4b6] p-2">
                        <LinkFacts step={e.link} from={from} to={to} />
                      </div>
                    </details>
                  </li>
                );
              })}
          </ul>
        </div>
      )}
    </section>
  );
}

/** The same names as a nested list, for screen readers and keyboard users. */
function NameList({ state, visible, onChoose, selected }: { state: WState; visible: WNode[]; onChoose: (k: string) => void; selected: string | null }) {
  const kids = new Map<string, WNode[]>();
  for (const n of visible) if (n.parent) kids.set(n.parent, [...(kids.get(n.parent) ?? []), n]);
  const item = (n: WNode): React.ReactNode => {
    const c = (kids.get(n.node.key) ?? []).sort((a, b) => a.node.name.localeCompare(b.node.name));
    return (
      <li key={n.node.key}>
        <button type="button" className="link text-left underline" aria-pressed={selected === n.node.key} onClick={() => onChoose(n.node.key)}>
          {n.node.name}
        </button>
        <span className="text-xs text-[#505a5f]">
          {" "}
          {n.depth > 0 ? `step ${n.depth}` : "middle"}
          {n.viaInferred ? " · name match only" : ""}
        </span>
        {c.length > 0 && <ul className="ml-5 list-disc">{c.map(item)}</ul>}
      </li>
    );
  };
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-sm font-bold min-h-[44px] flex items-center">The names on this picture as a list</summary>
      <ul className="mt-1 text-sm">{item(state.nodes[state.root])}</ul>
    </details>
  );
}

type Group = { tops: string[]; keys: string[]; other: boolean };

/**
 * Split the web into groups: names linked to each other without going through the middle name.
 * Each step-1 name starts a group with every name opened from it; two groups join when a record
 * links a name in one to a name in the other. Step-1 names with nothing opened and no such links
 * are put together in one "not linked to each other" group. At most 6 groups: the smallest are
 * added to that last group.
 */
export function groupBranches(state: WState, visible: WNode[], edges: { from: string; to: string }[]): Group[] {
  const on = new Set(visible.map((n) => n.node.key));
  const topOf = (k: string): string | null => {
    let c: string | null = k;
    for (let i = 0; c && i < 20; i++) {
      const n: WNode | undefined = state.nodes[c];
      if (!n || n.parent == null) return null;
      if (n.parent === state.root) return c;
      c = n.parent;
    }
    return null;
  };
  const tops = visible.filter((n) => n.parent === state.root).map((n) => n.node.key);
  const parent = new Map(tops.map((t) => [t, t]));
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    parent.set(x, r);
    return r;
  };
  const touched = new Set<string>();
  for (const e of edges) {
    if (e.from === state.root || e.to === state.root || !on.has(e.from) || !on.has(e.to)) continue;
    const a = topOf(e.from);
    const b = topOf(e.to);
    if (!a || !b) continue;
    if (a !== b) {
      parent.set(find(a), find(b));
      touched.add(a);
      touched.add(b);
    }
  }
  const members = new Map<string, string[]>();
  for (const n of visible) {
    if (n.node.key === state.root) continue;
    const t = topOf(n.node.key);
    if (!t) continue;
    const g = find(t);
    members.set(g, [...(members.get(g) ?? []), n.node.key]);
  }
  const all: Group[] = [];
  const lone: Group = { tops: [], keys: [], other: true };
  for (const [g, keys] of members) {
    const gTops = tops.filter((t) => find(t) === g);
    if (keys.length === 1 && !touched.has(gTops[0]!)) {
      lone.tops.push(...gTops);
      lone.keys.push(...keys);
    } else all.push({ tops: gTops, keys, other: false });
  }
  all.sort((a, b) => b.keys.length - a.keys.length);
  const keep = all.slice(0, lone.keys.length ? 5 : 6);
  for (const g of all.slice(keep.length)) {
    lone.tops.push(...g.tops);
    lone.keys.push(...g.keys);
  }
  if (lone.keys.length === 1 && !keep.length) return [{ ...lone, other: false }];
  return lone.keys.length ? [...keep, lone] : keep;
}
