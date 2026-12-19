import * as React from "react";
import { Link } from "wouter";
import { getRecordRoute } from "@/lib/routes";
import { formatAmount } from "@/lib/connections";

/**
 * Gantt-style timeline: one row per name, a bar from its first to its last record with a mark per record,
 * and outlined bars for periods (posts, regular paid jobs, company control).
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

export type SwimSpan = { lane: string; label: string; start: string; end: string | null; kind: "role" | "job" | "company" };
const SPAN_FILL = "#c9ced2";
const today = () => new Date().toISOString().slice(0, 10);

/** Put spans into as few rows as possible without overlap. */
function pack<T extends { a: number; b: number }>(items: T[]) {
  const rows: number[] = [];
  return items
    .sort((x, y) => x.a - y.a)
    .map((it) => {
      let r = rows.findIndex((endX) => endX + 4 < it.a);
      if (r < 0) r = rows.push(0) - 1;
      rows[r] = it.b;
      return { ...it, row: r };
    });
}

export function SwimlaneTimeline({ lanes, events, spans = [], caption }: { lanes: SwimLane[]; events: SwimEvent[]; spans?: SwimSpan[]; caption: string }) {
  const wrap = React.useRef<HTMLDivElement>(null);
  const [width, setWidth] = React.useState(800);
  React.useEffect(() => {
    if (!wrap.current) return;
    const ro = new ResizeObserver((e) => setWidth(Math.max(280, Math.floor(e[0].contentRect.width))));
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);

  const dated = events.filter((e) => e.date && !Number.isNaN(t(e.date)));
  const okSpans = spans.filter((sp) => !Number.isNaN(t(sp.start)));
  const years = [
    ...new Set([
      ...dated.map((e) => Number(e.date!.slice(0, 4))),
      ...okSpans.flatMap((sp) => [Number(sp.start.slice(0, 4)), Number((sp.end ?? today()).slice(0, 4))]),
    ]),
  ].sort((a, b) => a - b);
  const [from, setFrom] = React.useState<number | null>(null);
  const [to, setTo] = React.useState<number | null>(null);
  const [shown, setShown] = React.useState<Set<SwimKind>>(new Set(SWIM_KINDS.map((k) => k.kind)));
  const [showSpans, setShowSpans] = React.useState(true);
  const [hover, setHover] = React.useState<{ x: number; y: number; items?: SwimEvent[]; span?: SwimSpan } | null>(null);
  const [picked, setPicked] = React.useState<SwimEvent[] | null>(null);

  if (!years.length) return <p className="text-sm">No dated records to draw.</p>;
  const y0 = from ?? years[0];
  const y1 = to ?? years[years.length - 1];
  const inYears = (d: string) => Number(d.slice(0, 4)) >= y0 && Number(d.slice(0, 4)) <= y1;
  const visible = dated.filter((e) => shown.has(e.kind) && inYears(e.date!));
  const start = Date.UTC(y0, 0, 1);
  const end = Date.UTC(y1 + 1, 0, 1);
  const wide = width >= 640;
  const labelW = wide ? Math.min(230, Math.floor(width * 0.26)) : 0;
  const plotL = labelW + PAD_X;
  const plotW = width - plotL - PAD_X;
  const xOf = (d: string) => plotL + Math.max(0, Math.min(1, (t(d) - start) / (end - start))) * plotW;
  const visSpans = showSpans ? okSpans.filter((sp) => t(sp.start) < end && t(sp.end ?? today()) >= start) : [];
  const usedLanes = lanes.filter((l) => visible.some((e) => e.lane === l.key) || visSpans.some((sp) => sp.lane === l.key));

  // Layout: per name, a label (left column on wide screens, a line above on phones),
  // one bar from its first to its last record with the marks on it, then rows of bars for periods.
  const axisH = 22;
  const ACT = 24;
  const SPAN_ROW = 18;
  const LANE_GAP = 10;
  const NAME_LINE = wide ? 0 : 18;
  type Mark = { kinds: SwimKind[]; x: number; y: number; items: SwimEvent[] };
  const marks: Mark[] = [];
  const laneBoxes: { lane: SwimLane; top: number; h: number; barY: number; x1: number; x2: number; n: number; spans: (SwimSpan & { a: number; b: number; row: number; y: number })[] }[] = [];
  let y = axisH;
  for (const l of usedLanes) {
    const top = y;
    const barY = top + NAME_LINE + ACT / 2;
    const evs = visible.filter((e) => e.lane === l.key);
    const xs = evs.map((e) => xOf(e.date!));
    const buckets = new Map<number, Mark>();
    for (const e of evs) {
      const x = xOf(e.date!);
      const k = Math.round(x / 6);
      if (!buckets.has(k)) buckets.set(k, { kinds: [], x, y: barY, items: [] });
      const m = buckets.get(k)!;
      m.items.push(e);
      if (!m.kinds.includes(e.kind)) m.kinds.push(e.kind);
    }
    marks.push(...buckets.values());
    // A label that does not fit inside its bar sits to the right, so it takes up room in the row too.
    const packed = pack(
      visSpans
        .filter((sp) => sp.lane === l.key)
        .map((sp) => {
          const a = xOf(sp.start);
          const b = Math.max(a + 3, xOf(sp.end ?? today()));
          const outside = b - a <= 60;
          return { ...sp, a, b, bar: b, a0: a, end2: outside ? Math.min(plotL + plotW, b + 10 + sp.label.length * 6.6) : b };
        })
        .map((sp) => ({ ...sp, b: sp.end2 })),
    ).map((p) => ({ ...p, b: p.bar }));
    const rowsUsed = packed.length ? Math.max(...packed.map((p) => p.row)) + 1 : 0;
    const spanTop = top + NAME_LINE + ACT;
    const h = NAME_LINE + ACT + rowsUsed * SPAN_ROW + LANE_GAP;
    laneBoxes.push({ lane: l, top, h, barY, x1: xs.length ? Math.min(...xs) : 0, x2: xs.length ? Math.max(...xs) : 0, n: evs.length, spans: packed.map((p) => ({ ...p, y: spanTop + p.row * SPAN_ROW + 2 })) });
    y += h;
  }
  const height = y + 2;
  const yearTicks: number[] = [];
  const step = Math.max(1, Math.ceil((y1 - y0 + 1) / Math.max(2, Math.floor(plotW / 70))));
  for (let yr = y0; yr <= y1 + 1; yr += step) yearTicks.push(yr);

  const toggle = (k: SwimKind) => setShown((s) => {
    const n = new Set(s);
    if (n.has(k)) n.delete(k);
    else n.add(k);
    return n.size ? n : s;
  });
  const sel = "mt-1 block border-2 border-[#0b0c0c] bg-white px-2 py-1 font-normal";
  const cut = (text: string, px: number) => {
    const max = Math.floor(px / 6.6);
    return text.length > max ? (max > 3 ? text.slice(0, max - 1) + "…" : "") : text;
  };

  return (
    <figure className="min-w-0">
      <div className="mb-3 flex flex-wrap items-end gap-4 text-sm">
        <label className="font-bold">
          From
          <select className={sel} value={y0} onChange={(e) => setFrom(Number(e.target.value))}>
            {years.filter((v) => v <= y1).map((v) => <option key={v}>{v}</option>)}
          </select>
        </label>
        <label className="font-bold">
          To
          <select className={sel} value={y1} onChange={(e) => setTo(Number(e.target.value))}>
            {years.filter((v) => v >= y0).map((v) => <option key={v}>{v}</option>)}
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
          {okSpans.length > 0 && (
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={showSpans} onChange={() => setShowSpans((v) => !v)} />
              <svg width="18" height="10" aria-hidden="true"><rect x={0} y={1} width={18} height={8} rx={2} fill={SPAN_FILL} stroke="#505a5f" /></svg>
              Periods (posts, paid jobs, control of a company)
            </label>
          )}
        </fieldset>
      </div>
      <div ref={wrap} className="relative w-full border border-[#b1b4b6] bg-white" onMouseLeave={() => setHover(null)}>
        <svg width={width} height={height} role="img" aria-label={`${caption}. ${visible.length} records and ${visSpans.length} periods from ${y0} to ${y1}. The same records are listed below.`}>
          {laneBoxes.map((b, i) => (
            <rect key={b.lane.key} x={0} y={b.top} width={width} height={b.h} fill={i % 2 ? "#ffffff" : "#f6f6f6"} />
          ))}
          {wide && <line x1={labelW} x2={labelW} y1={0} y2={height} stroke="#b1b4b6" />}
          {yearTicks.map((yr) => {
            const x = plotL + ((Date.UTC(yr, 0, 1) - start) / (end - start)) * plotW;
            return (
              <g key={yr}>
                <line x1={x} x2={x} y1={axisH - 4} y2={height} stroke="#e1e1e1" strokeWidth={1} />
                {yr <= y1 && (
                  <text x={x + 3} y={14} fontSize={12} fill="#505a5f">
                    {yr}
                  </text>
                )}
              </g>
            );
          })}
          {laneBoxes.map((b) => (
            <g key={b.lane.key}>
              <text x={wide ? 8 : PAD_X} y={wide ? b.barY + 4 : b.top + 14} fontSize={13} fontWeight={700} fill="#0b0c0c">
                {cut(b.lane.label, wide ? labelW - 14 : width - 2 * PAD_X)}
              </text>
              {wide && b.lane.sublabel && (
                <text x={8} y={b.barY + 19} fontSize={11} fill="#505a5f">
                  {cut(b.lane.sublabel, labelW - 14)}
                </text>
              )}
              {b.n > 0 && <rect x={b.x1 - 3} y={b.barY - 4} width={Math.max(6, b.x2 - b.x1 + 6)} height={8} rx={4} fill="#dfe2e4" />}
              {b.spans.map((sp, si) => {
                const w = sp.b - sp.a;
                const inside = w > 60;
                const label = inside ? cut(sp.label, w - 10) : cut(sp.label, plotL + plotW - sp.b - 8);
                return (
                  <g key={si} style={{ cursor: "default" }} onMouseEnter={() => setHover({ x: sp.a, y: sp.y + 14, span: sp })}>
                    <rect x={sp.a} y={sp.y} width={w} height={13} rx={3} fill={SPAN_FILL} stroke="#505a5f" strokeWidth={1} strokeDasharray={sp.end ? undefined : "0"} />
                    {!sp.end && <path d={`M${sp.b - 1},${sp.y + 1} l5,5.5 l-5,5.5 Z`} fill="#505a5f" />}
                    {label && (
                      <text x={inside ? sp.a + 5 : sp.b + 8} y={sp.y + 10.5} fontSize={11} fill="#0b0c0c">
                        {label}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          ))}
          {marks.map((m, i) => (
            <g
              key={i}
              style={{ cursor: "pointer" }}
              onMouseEnter={() => setHover({ x: m.x, y: m.y, items: m.items })}
              onClick={() => setPicked(m.items)}
            >
              <circle cx={m.x} cy={m.y} r={11} fill="transparent" />
              {m.kinds.map((k, ki) => (
                <Shape key={k} kind={k} x={m.x + (ki - (m.kinds.length - 1) / 2) * 9} y={m.y} r={m.items.length > 1 ? 5.5 : 4.5} />
              ))}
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
            {hover.span && (
              <p>
                <strong>{hover.span.label}</strong>
                <br />
                {day(hover.span.start)} to {hover.span.end ? day(hover.span.end) : "now (no end date given)"}
              </p>
            )}
            {hover.items?.slice(0, 4).map((e) => (
              <p key={e.recordId} className="mb-1">
                <strong>{day(e.date)}</strong> – {e.title}
                {e.amount ? ` (${formatAmount(e.amount)})` : ""}
              </p>
            ))}
            {hover.items && hover.items.length > 4 && <p>and {hover.items.length - 4} more. Click to list them.</p>}
            {hover.items && hover.items.length <= 4 && <p className="text-[#505a5f]">Click to open.</p>}
          </div>
        )}
      </div>
      <figcaption className="mt-2 text-xs text-[#505a5f]">
        {caption}. The pale bar runs from its first to its last record in the years chosen, and each mark is one record on the date it gives; marks on the same spot are combined. Click or tap a mark to list its records.
        {okSpans.length > 0 && " Outlined bars are periods with a start date: posts and committee seats, regular paid jobs, and directorships or control of a company. An arrow means no end date is given."}
      </figcaption>
      {visSpans.length > 0 && (
        <details className="mt-2 text-sm">
          <summary className="link cursor-pointer">List the {visSpans.length} periods shown as bars</summary>
          <ul className="mt-2 space-y-1">
            {[...visSpans].sort((a, b) => a.start.localeCompare(b.start)).map((sp, i) => (
              <li key={i}>
                {day(sp.start)} to {sp.end ? day(sp.end) : "now (no end date given)"} – {sp.label}
                {lanes.find((l) => l.key === sp.lane) && ` (${lanes.find((l) => l.key === sp.lane)!.label})`}
              </li>
            ))}
          </ul>
        </details>
      )}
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
