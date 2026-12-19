import * as React from "react";
import { Link } from "wouter";
import { getRecordRoute } from "@/lib/routes";
import { formatAmount } from "@/lib/connections";

/**
 * Timeline picture: one band per name, one mark per record, placed by date.
 * Four kinds of record, each with its own colour AND shape (so colour is never the only cue).
 * Palette: the first three validated categorical slots plus neutral grey (dataviz reference palette).
 */

export type SwimKind = "money" | "contract" | "contact" | "declared";
export type SwimLane = { key: string; label: string; sublabel?: string; href?: string };
export type SwimEvent = { recordId: number; date: string | null; kind: SwimKind; lane: string; title: string; amount: number | null; otherName?: string | null; inferred?: boolean };

export const SWIM_KINDS: { kind: SwimKind; label: string; color: string }[] = [
  { kind: "money", label: "Donations and support", color: "#257de0" },
  { kind: "contract", label: "Public contracts", color: "#f47230" },
  { kind: "contact", label: "Contact with ministers", color: "#00b894" },
  { kind: "declared", label: "Other declared interests and roles", color: "#505a5f" },
];
const COLOR = Object.fromEntries(SWIM_KINDS.map((k) => [k.kind, k.color])) as Record<SwimKind, string>;
const ROW = 13; // height of each kind's row inside a band
const LABEL = 20; // lane label line above each band
const GAP = 10;
const PAD_X = 12;

function Shape({ kind, x, y, r, ring = true }: { kind: SwimKind; x: number; y: number; r: number; ring?: boolean }) {
  const common = { fill: COLOR[kind], stroke: ring ? "#ffffff" : "none", strokeWidth: ring ? 2 : 0 };
  if (kind === "money") return <circle cx={x} cy={y} r={r} {...common} />;
  if (kind === "contract") return <rect x={x - r} y={y - r} width={r * 2} height={r * 2} rx={1.5} {...common} />;
  if (kind === "contact") return <path d={`M${x},${y - r - 1} L${x + r + 1},${y + r} L${x - r - 1},${y + r} Z`} {...common} />;
  return <path d={`M${x},${y - r - 1} L${x + r + 1},${y} L${x},${y + r + 1} L${x - r - 1},${y} Z`} {...common} />;
}

export function SwimLegend() {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-label="Key">
      {SWIM_KINDS.map((k) => (
        <li key={k.kind} className="flex items-center gap-1.5">
          <svg width="14" height="14" aria-hidden="true">
            <Shape kind={k.kind} x={7} y={7} r={5} ring={false} />
          </svg>
          {k.label}
        </li>
      ))}
    </ul>
  );
}

const t = (d: string) => new Date(d + "T00:00:00Z").getTime();
function day(d: string | null) {
  if (!d) return "No date given";
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? d : x.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function SwimlaneTimeline({ lanes, events, caption }: { lanes: SwimLane[]; events: SwimEvent[]; caption: string }) {
  const wrap = React.useRef<HTMLDivElement>(null);
  const [width, setWidth] = React.useState(800);
  React.useEffect(() => {
    if (!wrap.current) return;
    const ro = new ResizeObserver((e) => setWidth(Math.max(280, Math.floor(e[0].contentRect.width))));
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);

  const dated = events.filter((e) => e.date && !Number.isNaN(t(e.date)));
  const years = [...new Set(dated.map((e) => Number(e.date!.slice(0, 4))))].sort((a, b) => a - b);
  const [from, setFrom] = React.useState<number | null>(null);
  const [to, setTo] = React.useState<number | null>(null);
  const [shown, setShown] = React.useState<Set<SwimKind>>(new Set(SWIM_KINDS.map((k) => k.kind)));
  const [hover, setHover] = React.useState<{ x: number; y: number; items: SwimEvent[] } | null>(null);
  const [picked, setPicked] = React.useState<SwimEvent[] | null>(null);

  if (!dated.length) return <p className="text-sm">No dated records to draw.</p>;
  const y0 = from ?? years[0];
  const y1 = to ?? years[years.length - 1];
  const visible = dated.filter((e) => shown.has(e.kind) && Number(e.date!.slice(0, 4)) >= y0 && Number(e.date!.slice(0, 4)) <= y1);
  const start = Date.UTC(y0, 0, 1);
  const end = Date.UTC(y1 + 1, 0, 1);
  const plotW = width - PAD_X * 2;
  const xOf = (d: string) => PAD_X + ((t(d) - start) / (end - start)) * plotW;
  const usedLanes = lanes.filter((l) => dated.some((e) => e.lane === l.key));
  const bandH = LABEL + ROW * SWIM_KINDS.length + GAP;
  const axisH = 22;
  const height = axisH + usedLanes.length * bandH + 4;

  // Marks that land on the same spot are drawn once and listed together.
  type Mark = { lane: string; kind: SwimKind; x: number; y: number; items: SwimEvent[] };
  const marks = new Map<string, Mark>();
  usedLanes.forEach((l, li) => {
    for (const e of visible.filter((v) => v.lane === l.key)) {
      const x = xOf(e.date!);
      const ki = SWIM_KINDS.findIndex((k) => k.kind === e.kind);
      const y = axisH + li * bandH + LABEL + ki * ROW + ROW / 2;
      const k = `${l.key}|${e.kind}|${Math.round(x / 4)}`;
      if (!marks.has(k)) marks.set(k, { lane: l.key, kind: e.kind, x, y, items: [] });
      marks.get(k)!.items.push(e);
    }
  });
  const yearTicks: number[] = [];
  const step = Math.max(1, Math.ceil((y1 - y0 + 1) / Math.max(2, Math.floor(plotW / 70))));
  for (let y = y0; y <= y1 + 1; y += step) yearTicks.push(y);

  const toggle = (k: SwimKind) => setShown((s) => {
    const n = new Set(s);
    if (n.has(k)) n.delete(k);
    else n.add(k);
    return n.size ? n : s;
  });
  const sel = "mt-1 block border-2 border-[#0b0c0c] bg-white px-2 py-1 font-normal";

  return (
    <figure className="min-w-0">
      <div className="mb-3 flex flex-wrap items-end gap-4 text-sm">
        <label className="font-bold">
          From
          <select className={sel} value={y0} onChange={(e) => setFrom(Number(e.target.value))}>
            {years.filter((y) => y <= y1).map((y) => <option key={y}>{y}</option>)}
          </select>
        </label>
        <label className="font-bold">
          To
          <select className={sel} value={y1} onChange={(e) => setTo(Number(e.target.value))}>
            {years.filter((y) => y >= y0).map((y) => <option key={y}>{y}</option>)}
          </select>
        </label>
        <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
          <legend className="font-bold">Show</legend>
          {SWIM_KINDS.map((k) => (
            <label key={k.kind} className="flex items-center gap-1.5">
              <input type="checkbox" checked={shown.has(k.kind)} onChange={() => toggle(k.kind)} />
              <svg width="12" height="12" aria-hidden="true"><Shape kind={k.kind} x={6} y={6} r={4} ring={false} /></svg>
              {k.label}
            </label>
          ))}
        </fieldset>
      </div>
      <div ref={wrap} className="relative w-full border border-[#b1b4b6] bg-white" onMouseLeave={() => setHover(null)}>
        <svg width={width} height={height} role="img" aria-label={`${caption}. ${visible.length} records from ${y0} to ${y1}. The same records are listed below.`}>
          {yearTicks.map((y) => {
            const x = PAD_X + ((Date.UTC(y, 0, 1) - start) / (end - start)) * plotW;
            return (
              <g key={y}>
                <line x1={x} x2={x} y1={axisH - 4} y2={height} stroke="#e5e5e5" strokeWidth={1} />
                {y <= y1 && (
                  <text x={x + 3} y={14} fontSize={12} fill="#505a5f">
                    {y}
                  </text>
                )}
              </g>
            );
          })}
          {usedLanes.map((l, li) => (
            <g key={l.key}>
              <rect x={0} y={axisH + li * bandH} width={width} height={bandH - GAP / 2} fill={li % 2 ? "#ffffff" : "#f8f8f8"} />
              <text x={PAD_X} y={axisH + li * bandH + 14} fontSize={13} fontWeight={700} fill="#0b0c0c">
                {l.label.length > width / 8 ? l.label.slice(0, Math.floor(width / 8) - 1) + "…" : l.label}
                {l.sublabel && width > 560 && (
                  <tspan fontWeight={400} fill="#505a5f">
                    {"  "}
                    {l.sublabel}
                  </tspan>
                )}
              </text>
            </g>
          ))}
          {[...marks.values()].map((m, i) => (
            <g
              key={i}
              style={{ cursor: "pointer" }}
              onMouseEnter={() => setHover({ x: m.x, y: m.y, items: m.items })}
              onClick={() => setPicked(m.items)}
            >
              <circle cx={m.x} cy={m.y} r={11} fill="transparent" />
              <Shape kind={m.kind} x={m.x} y={m.y} r={m.items.length > 1 ? 5.5 : 4.5} />
            </g>
          ))}
        </svg>
        {hover && (
          <div
            className="pointer-events-none absolute z-10 max-w-[18rem] border border-[#0b0c0c] bg-white p-2 text-xs shadow"
            style={{
              left: Math.max(0, Math.min(hover.x + 12, width - 290)),
              ...(hover.y > height / 2 ? { bottom: height - hover.y + 12 } : { top: hover.y + 12 }),
            }}
          >
            {hover.items.slice(0, 4).map((e) => (
              <p key={e.recordId} className="mb-1">
                <strong>{day(e.date)}</strong> – {e.title}
                {e.amount ? ` (${formatAmount(e.amount)})` : ""}
              </p>
            ))}
            {hover.items.length > 4 && <p>and {hover.items.length - 4} more. Click to list them.</p>}
            {hover.items.length <= 4 && <p className="text-[#505a5f]">Click to open.</p>}
          </div>
        )}
      </div>
      <figcaption className="mt-2 text-xs text-[#505a5f]">
        {caption}. Each mark is one record, placed on the date it gives; marks on the same spot are combined. Click or tap a mark to list its records.
      </figcaption>
      {picked && (
        <div className="mt-3 border-2 border-[#0b0c0c] bg-white p-3" role="region" aria-label="Records you picked on the timeline">
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-bold">{picked.length === 1 ? "The record you picked" : `${picked.length} records you picked`}</h3>
            <button type="button" className="link text-sm" onClick={() => setPicked(null)}>
              Close
            </button>
          </div>
          <ul className="mt-2 space-y-1 text-sm">
            {picked.map((e) => (
              <li key={e.recordId}>
                <Link href={getRecordRoute(e.recordId)} className="link">
                  {day(e.date)}
                </Link>{" "}
                – {e.title}
                {e.amount ? ` (${formatAmount(e.amount)})` : ""}
                {e.inferred && " – matched by name only"}
              </li>
            ))}
          </ul>
        </div>
      )}
    </figure>
  );
}
