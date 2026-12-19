import { shortDate } from "@/lib/format";
import * as React from "react";
import { YearBars } from "@/components/YearBars";
import { Link } from "wouter";
import { getRecordRoute } from "@/lib/routes";
import { formatAmount } from "@/lib/connections";

/**
 * Gantt-style timeline: one row per name, a mark per record on the date it gives (with its amount written
 * beside it where there is room), and bars for periods (posts, regular paid jobs, company control).
 * Six kinds of record, each with its own colour AND shape (so colour is never the only cue).
 * Palette: validated categorical slots (checked with the dataviz palette script) plus neutral grey.
 */

export type SwimKind = "money" | "contract" | "contact" | "work" | "gift" | "declared";
export type SwimLane = { key: string; label: string; sublabel?: string; href?: string };
export type SwimEvent = {
  recordId: number;
  date: string | null;
  kind: SwimKind;
  lane: string;
  title: string;
  amount: number | null;
  otherName?: string | null;
  inferred?: boolean;
  /** Drawn as an outline: the record does not involve the person or organisation the page is about. */
  context?: boolean;
  /** An older register entry with no record page of its own. */
  archived?: boolean;
};

export const SWIM_KINDS: { kind: SwimKind; label: string; color: string }[] = [
  { kind: "work", label: "Payments for work", color: "#6a4ce2" },
  { kind: "money", label: "Donations and support", color: "#257de0" },
  { kind: "gift", label: "Gifts, visits and hospitality", color: "#ee7fac" },
  { kind: "contract", label: "Public contracts", color: "#f47230" },
  { kind: "contact", label: "Contact with ministers", color: "#00b894" },
  { kind: "declared", label: "Other interests and records", color: "#505a5f" },
];
const COLOR = Object.fromEntries(SWIM_KINDS.map((k) => [k.kind, k.color])) as Record<SwimKind, string>;
const PAD_X = 12;

function Shape({ kind, x, y, r, ring = true, hollow = false }: { kind: SwimKind; x: number; y: number; r: number; ring?: boolean; hollow?: boolean }) {
  const common = hollow
    ? { fill: "#ffffff", stroke: COLOR[kind], strokeWidth: 1.75 }
    : { fill: COLOR[kind], stroke: ring ? "#ffffff" : "none", strokeWidth: ring ? 2 : 0 };
  if (kind === "money") return <circle cx={x} cy={y} r={r} {...common} />;
  if (kind === "contract") return <rect x={x - r} y={y - r} width={r * 2} height={r * 2} rx={1.5} {...common} />;
  if (kind === "contact") return <path d={`M${x},${y - r - 1} L${x + r + 1},${y + r} L${x - r - 1},${y + r} Z`} {...common} />;
  if (kind === "gift") return <path d={`M${x},${y + r + 1} L${x + r + 1},${y - r} L${x - r - 1},${y - r} Z`} {...common} />;
  if (kind === "work")
    return <path d={`M${x - r * 0.95},${y - r * 0.55} L${x},${y - r * 1.1} L${x + r * 0.95},${y - r * 0.55} L${x + r * 0.95},${y + r * 0.55} L${x},${y + r * 1.1} L${x - r * 0.95},${y + r * 0.55} Z`} {...common} />;
  return <path d={`M${x},${y - r - 1} L${x + r + 1},${y} L${x},${y + r + 1} L${x - r - 1},${y} Z`} {...common} />;
}

/** The key. Pass `kinds` to list only the kinds a picture uses, and `outlined` when some marks are outlines. */
export function SwimLegend({ kinds, outlined = false }: { kinds?: SwimKind[]; outlined?: boolean }) {
  const list = kinds ? SWIM_KINDS.filter((k) => kinds.includes(k.kind)) : SWIM_KINDS;
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-label="Key">
      {list.map((k) => (
        <li key={k.kind} className="flex items-center gap-1.5">
          <svg width="14" height="14" aria-hidden="true">
            <Shape kind={k.kind} x={7} y={7} r={5} ring={false} />
          </svg>
          {k.label}
        </li>
      ))}
      {outlined && (
        <li className="flex items-center gap-1.5">
          <svg width="14" height="14" aria-hidden="true">
            <circle cx={7} cy={7} r={5} fill="#ffffff" stroke="#505a5f" strokeWidth={1.75} />
          </svg>
          Outlined: the organisation&rsquo;s own record with someone else
        </li>
      )}
    </ul>
  );
}

/** £373,130 → £373k; £1,250,000 → £1.3m */
function shortMoney(v: number) {
  if (v >= 1e6) return `£${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}m`;
  if (v >= 1e4) return `£${Math.round(v / 1e3)}k`;
  if (v >= 1e3) return `£${(v / 1e3).toFixed(1)}k`;
  return `£${Math.round(v)}`;
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const t = (d: string) => new Date(d + "T00:00:00Z").getTime();
function day(d: string | null) {
  if (!d) return "No date given";
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? d : shortDate(x);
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

export function SwimlaneTimeline({ lanes, events, spans = [], caption, yearBars = false }: { lanes: SwimLane[]; events: SwimEvent[]; spans?: SwimSpan[]; caption: string; yearBars?: boolean }) {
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
  const labelW = wide ? Math.min(280, Math.floor(width * 0.3)) : 0;
  const plotL = labelW + PAD_X;
  const plotW = width - plotL - PAD_X - 8;
  const xOf = (d: string) => plotL + Math.max(0, Math.min(1, (t(d) - start) / (end - start))) * plotW;
  const visSpans = showSpans ? okSpans.filter((sp) => t(sp.start) < end && t(sp.end ?? today()) >= start) : [];
  const usedLanes = lanes.filter((l) => visible.some((e) => e.lane === l.key) || visSpans.some((sp) => sp.lane === l.key));

  // Layout per name: its label (left column on wide screens, lines above on phones), a row of marks with
  // amounts written above them where there is room, then rows of bars for periods.
  const axisH = 26;
  const MARK_ROW = 38;
  const SPAN_ROW = 18;
  const LANE_GAP = 10;
  const textW = labelW - 16;
  type Mark = { kinds: SwimKind[]; x: number; y: number; items: SwimEvent[]; hollow: boolean; label: string | null };
  const marks: Mark[] = [];
  const laneBoxes: { lane: SwimLane; top: number; h: number; barY: number; spans: (SwimSpan & { a: number; b: number; row: number; y: number })[] }[] = [];
  let y = axisH;
  for (const l of usedLanes) {
    const top = y;
    const nameLines = wide ? Math.min(2, Math.ceil((l.label.length * 7.6) / textW)) : 1;
    const subLines = l.sublabel ? (wide ? Math.min(4, Math.ceil((l.sublabel.length * 6.4) / textW)) : 1) : 0;
    const labelH = nameLines * 18 + subLines * 16 + 12;
    const head = wide ? 0 : labelH - 4;
    const barY = top + head + 26;
    const evs = visible.filter((e) => e.lane === l.key);
    const buckets = new Map<string, Mark>();
    for (const e of evs) {
      const x = xOf(e.date!);
      const k = `${Math.round(x / 8)}|${e.context ? 1 : 0}`;
      if (!buckets.has(k)) buckets.set(k, { kinds: [], x, y: barY, items: [], hollow: !!e.context, label: null });
      const m = buckets.get(k)!;
      m.items.push(e);
      if (!m.kinds.includes(e.kind)) m.kinds.push(e.kind);
    }
    // Write the amount (or the number of records) above a mark when it does not run into the one before.
    const laneMarks = [...buckets.values()].sort((p, q) => (p.hollow === q.hollow ? p.x - q.x : p.hollow ? 1 : -1));
    let lastRight = -Infinity;
    for (const m of laneMarks.filter((mm) => !mm.hollow).sort((p, q) => p.x - q.x)) {
      const sum = m.items.reduce((acc, e) => acc + (e.amount ?? 0), 0);
      const text = sum ? shortMoney(sum) : m.items.length > 1 ? `×${m.items.length}` : null;
      if (!text) continue;
      const w = text.length * 6.4;
      const left = Math.max(plotL, Math.min(plotL + plotW - w, m.x - w / 2));
      if (left > lastRight + 4) {
        m.label = text;
        lastRight = left + w;
      }
    }
    marks.push(...laneMarks);
    // A label that does not fit inside its bar sits to the right, so it takes up room in the row too.
    const packed = pack(
      visSpans
        .filter((sp) => sp.lane === l.key)
        .map((sp) => {
          const a = xOf(sp.start);
          const b = Math.max(a + 3, xOf(sp.end ?? today()));
          const outside = b - a <= 60;
          return { ...sp, a, b, bar: b, end2: outside ? Math.min(plotL + plotW, b + 10 + sp.label.length * 6.6) : b };
        })
        .map((sp) => ({ ...sp, b: sp.end2 })),
    ).map((p) => ({ ...p, b: p.bar }));
    const rowsUsed = packed.length ? Math.max(...packed.map((p) => p.row)) + 1 : 0;
    const spanTop = barY + 14;
    const h = Math.max(wide ? labelH : 0, head + 40 + rowsUsed * SPAN_ROW) + LANE_GAP;
    laneBoxes.push({ lane: l, top, h, barY, spans: packed.map((p) => ({ ...p, y: spanTop + p.row * SPAN_ROW + 2 })) });
    y += h;
  }
  const height = y + 2;

  // Ticks: quarters for short ranges, years otherwise; a line for today.
  const nYears = y1 - y0 + 1;
  const ticks: { x: number; label: string | null; major: boolean }[] = [];
  const atX = (ms: number) => plotL + ((ms - start) / (end - start)) * plotW;
  if (nYears <= 3) {
    const perQ = plotW / (nYears * 4);
    for (let yr = y0; yr <= y1; yr++)
      for (let q = 0; q < 4; q++) {
        const label = q === 0 ? String(yr) : perQ >= 34 ? MONTHS[q * 3] : null;
        ticks.push({ x: atX(Date.UTC(yr, q * 3, 1)), label, major: q === 0 });
      }
  } else {
    const step = Math.max(1, Math.ceil(nYears / Math.max(2, Math.floor(plotW / 56))));
    for (let yr = y0; yr <= y1; yr++) ticks.push({ x: atX(Date.UTC(yr, 0, 1)), label: (yr - y0) % step === 0 ? String(yr) : null, major: true });
  }
  const nowMs = Date.now();
  const todayX = nowMs >= start && nowMs < end ? atX(nowMs) : null;
  // Keep the "Today" label clear of the tick labels.
  if (todayX != null) for (const tk of ticks) if (tk.label && tk.x < todayX && tk.x + tk.label.length * 7.5 + 3 > todayX - 40) tk.label = null;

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
  const kindsHere = SWIM_KINDS.filter((k) => dated.some((e) => e.kind === k.kind));
  const kindLabel = Object.fromEntries(SWIM_KINDS.map((k) => [k.kind, k.label])) as Record<SwimKind, string>;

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
          {kindsHere.map((k) => (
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
      {yearBars && visible.some((e) => e.amount && !e.context) && (
        <div className="mb-4 border border-[#b1b4b6] bg-white p-3">
          <h3 className="mb-1 text-base font-bold">Amounts stated, per year</h3>
          <p className="mb-2 text-sm text-[#3f474b]">The same records as the timeline below, added up per year. Hollow marks (other names' records) are not counted.</p>
          <YearBars
            series={SWIM_KINDS.filter((k) => ["money", "contract", "gift", "work"].includes(k.kind)).map((k) => ({ id: k.kind, label: k.label, color: k.color }))}
            points={visible.filter((e) => e.amount && !e.context).map((e) => ({ year: Number(e.date!.slice(0, 4)), series: e.kind, amount: e.amount ?? 0, records: 1 }))}
            from={y0}
            to={y1}
            caption={`Amounts stated per year on the timeline of ${caption.replace(/^Records on the trail of /, "").replace(/, one row per name$/, "")}`}
            height={180}
          />
        </div>
      )}
      <div ref={wrap} className="relative w-full border border-[#b1b4b6] bg-white" onMouseLeave={() => setHover(null)}>
        <svg width={width} height={height} role="img" aria-label={`${caption}. ${visible.length} records and ${visSpans.length} periods from ${y0} to ${y1}. The same records are listed below.`}>
          {laneBoxes.map((b, i) => (
            <rect key={b.lane.key} x={0} y={b.top} width={width} height={b.h} fill={i % 2 ? "#ffffff" : "#f6f6f6"} />
          ))}
          {wide && <line x1={labelW} x2={labelW} y1={0} y2={height} stroke="#b1b4b6" />}
          {ticks.map((tk, i) => (
            <g key={i}>
              <line x1={tk.x} x2={tk.x} y1={tk.label ? axisH - 8 : axisH - 3} y2={height} stroke={tk.major ? "#d5d8da" : "#ececec"} strokeWidth={1} />
              {tk.label && (
                <text x={tk.x + 3} y={15} fontSize={12} fontWeight={tk.major ? 700 : 400} fill="#505a5f">
                  {tk.label}
                </text>
              )}
            </g>
          ))}
          {laneBoxes.map((b) => (
            <line key={b.lane.key} x1={plotL} x2={plotL + plotW} y1={b.barY} y2={b.barY} stroke="#c9ced2" strokeWidth={1} />
          ))}
          {todayX != null && (
            <g>
              <line x1={todayX} x2={todayX} y1={axisH - 6} y2={height} stroke="#0b0c0c" strokeWidth={1} strokeDasharray="3 3" />
              <text x={todayX - 3} y={axisH - 9} fontSize={11} textAnchor="end" fill="#0b0c0c">
                Today
              </text>
            </g>
          )}
          {!wide &&
            laneBoxes.map((b) => (
              <g key={b.lane.key}>
                <text x={PAD_X} y={b.top + 15} fontSize={13} fontWeight={700} fill="#0b0c0c">
                  {cut(b.lane.label, width - 2 * PAD_X)}
                </text>
                {b.lane.sublabel && (
                  <text x={PAD_X} y={b.top + 31} fontSize={11} fill="#3f474b">
                    {cut(b.lane.sublabel, width - 2 * PAD_X)}
                  </text>
                )}
              </g>
            ))}
          {laneBoxes.map((b) => (
            <g key={b.lane.key}>
              {b.spans.map((sp, si) => {
                const w = sp.b - sp.a;
                const inside = w > 60;
                const label = inside ? cut(sp.label, w - 10) : cut(sp.label, plotL + plotW - sp.b - 8);
                return (
                  <g key={si} style={{ cursor: "default" }} onMouseEnter={() => setHover({ x: sp.a, y: sp.y + 14, span: sp })}>
                    <rect x={sp.a} y={sp.y} width={w} height={13} rx={3} fill={SPAN_FILL} stroke="#505a5f" strokeWidth={1} />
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
                <Shape key={k} kind={k} hollow={m.hollow} x={m.x + (ki - (m.kinds.length - 1) / 2) * 10} y={m.y} r={m.hollow ? 4 : m.items.length > 1 ? 6 : 5} />
              ))}
              {m.label && (
                <text x={Math.max(plotL + (m.label.length * 6.4) / 2, Math.min(plotL + plotW - (m.label.length * 6.4) / 2, m.x))} y={m.y - 11} fontSize={11} textAnchor="middle" fill="#0b0c0c">
                  {m.label}
                </text>
              )}
            </g>
          ))}
        </svg>
        {wide &&
          laneBoxes.map((b) => (
            <div key={b.lane.key} className="absolute overflow-hidden px-2 pt-1.5" style={{ left: 0, top: b.top, width: labelW, height: b.h - 2 }}>
              <p className="text-[13px] font-bold leading-[18px] line-clamp-2 break-words">
                {b.lane.href ? (
                  <Link href={b.lane.href} className="link">
                    {b.lane.label}
                  </Link>
                ) : (
                  b.lane.label
                )}
              </p>
              {b.lane.sublabel && <p className="text-xs leading-4 text-[#3f474b] line-clamp-4">{b.lane.sublabel}</p>}
            </div>
          ))}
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
              <p key={e.recordId + (e.date ?? "") + e.title} className="mb-1">
                <strong>{day(e.date)}</strong> · {kindLabel[e.kind]}
                <br />
                {e.title}
                {e.amount ? ` (${formatAmount(e.amount)})` : ""}
                {e.inferred ? (e.archived ? " – organisation matched by name only" : " – matched by name only") : ""}
              </p>
            ))}
            {hover.items && hover.items.length > 4 && <p>and {hover.items.length - 4} more. Click to list them.</p>}
            {hover.items && hover.items.length <= 4 && <p className="text-[#505a5f]">Click to list {hover.items.length === 1 ? "it" : "them"}.</p>}
          </div>
        )}
      </div>
      <figcaption className="mt-2 text-xs text-[#505a5f]">
        {caption}. Each mark is one record on the date it gives, with its amount written above where there is room (&times;3 means three records on about the same day). Hover over a mark to see what it is, or click or tap it to list its records.
        {todayX != null && " The dashed line is today."}
        {okSpans.length > 0 && " Grey bars are periods with a start date: posts and committee seats, regular paid jobs, and directorships or control of a company. An arrow means no end date is given."}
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
            {picked.map((e, i) => (
              <li key={i}>
                {e.archived ? (
                  <strong>{day(e.date)}</strong>
                ) : (
                  <Link href={getRecordRoute(e.recordId)} className="link">
                    {day(e.date)}
                  </Link>
                )}{" "}
                – {kindLabel[e.kind]}: {e.title}
                {e.amount ? ` (${formatAmount(e.amount)})` : ""}
                {e.inferred && (e.archived ? " – organisation matched by name only" : " – matched by name only")}
              </li>
            ))}
          </ul>
        </div>
      )}
    </figure>
  );
}
