import * as React from "react";

export function shortMoney(v: number) {
  if (v >= 1e6) return `£${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}m`;
  if (v >= 1e4) return `£${Math.round(v / 1e3)}k`;
  if (v >= 1e3) return `£${(v / 1e3).toFixed(1)}k`;
  return `£${Math.round(v)}`;
}
const fullMoney = (v: number) => `£${Math.round(v).toLocaleString("en-GB")}`;

export type YearSeries = { id: string; label: string; color: string; hatch?: boolean };
export type YearPoint = { year: number; series: string; amount: number; records: number };

/** A round step for the money axis: 1, 2 or 5 times a power of ten. */
function niceStep(max: number, ticks = 4) {
  const raw = max / ticks;
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  const m = raw / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
}

/**
 * Amounts stated per year, one bar per year, stacked by kind. One money axis only.
 * Hover, focus or tap a bar for the figures; the same figures are in a table under the chart.
 */
export function YearBars({
  series,
  points,
  from,
  to,
  caption,
  height = 200,
}: {
  series: YearSeries[];
  points: YearPoint[];
  from?: number;
  to?: number;
  caption: string;
  height?: number;
}) {
  const wrap = React.useRef<HTMLDivElement>(null);
  const [width, setWidth] = React.useState(700);
  const [hover, setHover] = React.useState<number | null>(null);
  React.useEffect(() => {
    if (!wrap.current) return;
    const ro = new ResizeObserver((e) => setWidth(Math.max(260, Math.floor(e[0].contentRect.width))));
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);

  const used = series.filter((s) => points.some((p) => p.series === s.id && p.amount > 0));
  const yearsWith = points.filter((p) => used.some((s) => s.id === p.series)).map((p) => p.year);
  if (!used.length || !yearsWith.length) return null;
  const y0 = from ?? Math.min(...yearsWith);
  const y1 = to ?? Math.max(...yearsWith);
  const years: number[] = [];
  for (let y = y0; y <= y1; y++) years.push(y);
  const cell = (y: number, s: string) => points.filter((p) => p.year === y && p.series === s).reduce((a, p) => ({ amount: a.amount + p.amount, records: a.records + p.records }), { amount: 0, records: 0 });
  const totals = years.map((y) => used.reduce((a, s) => a + cell(y, s.id).amount, 0));
  const max = Math.max(...totals, 1);
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;

  const axisW = 52;
  const padT = 10;
  const padB = 24;
  const plotW = width - axisW - 4;
  const plotH = height - padT - padB;
  const slot = plotW / years.length;
  const barW = Math.max(3, Math.min(36, slot * 0.7));
  const yOf = (v: number) => padT + plotH - (v / top) * plotH;
  const labelEvery = Math.ceil(years.length / Math.max(2, Math.floor(plotW / 44)));
  const ticks: number[] = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v);

  const hy = hover != null ? years[hover] : null;
  return (
    <figure className="min-w-0">
      <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Key">
        {used.map((s) => (
          <li key={s.id} className="flex items-center gap-1.5">
            <svg width="14" height="14" aria-hidden="true">
              <rect x="1" y="1" width="12" height="12" rx="2" fill={s.color} />
              {s.hatch && <rect x="1" y="1" width="12" height="12" rx="2" fill="url(#yb-hatch)" />}
            </svg>
            {s.label}
          </li>
        ))}
      </ul>
      <div ref={wrap} className="relative">
        <svg width={width} height={height} role="group" aria-label={`${caption}. The figures are in the table below.`} className="block">
          <defs>
            <pattern id="yb-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill="transparent" />
              <line x1="0" y1="0" x2="0" y2="6" stroke="#ffffff" strokeWidth="2" />
            </pattern>
          </defs>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={axisW} x2={width - 4} y1={yOf(v)} y2={yOf(v)} stroke="#e3e3e0" />
              <text x={axisW - 6} y={yOf(v) + 4} textAnchor="end" fontSize="11" fill="#505a5f">
                {v === 0 ? "£0" : shortMoney(v)}
              </text>
            </g>
          ))}
          {years.map((y, i) => {
            const cx = axisW + slot * i + slot / 2;
            let acc = 0;
            const segs = used
              .map((s) => ({ s, v: cell(y, s.id).amount }))
              .filter((x) => x.v > 0)
              .map((x, k, arr) => {
                const yTop = yOf(acc + x.v);
                const yBot = yOf(acc);
                acc += x.v;
                // 2px gap between stacked parts; the top part gets rounded ends.
                const h = Math.max(1, yBot - yTop - (k > 0 ? 2 : 0));
                return { ...x, y: yTop, h, last: k === arr.length - 1 };
              });
            return (
              <g key={y}>
                {segs.map((g) => (
                  <g key={g.s.id}>
                    <rect x={cx - barW / 2} y={g.y} width={barW} height={g.h} rx={g.last ? Math.min(4, barW / 2) : 0} fill={g.s.color} />
                    {g.s.hatch && <rect x={cx - barW / 2} y={g.y} width={barW} height={g.h} fill="url(#yb-hatch)" />}
                  </g>
                ))}
                {i % labelEvery === 0 && (
                  <text x={cx} y={height - 6} textAnchor="middle" fontSize="11" fill="#505a5f">
                    {y}
                  </text>
                )}
                {/* Hit area larger than the bar, for mouse, keyboard and touch. */}
                <rect
                  x={axisW + slot * i}
                  y={padT}
                  width={slot}
                  height={plotH}
                  fill={hover === i ? "rgba(11,12,12,0.06)" : "transparent"}
                  tabIndex={0}
                  role="button"
                  aria-label={`${y}: ${totals[i] ? fullMoney(totals[i]) : "no amounts"} stated`}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  onClick={() => setHover(i)}
                />
              </g>
            );
          })}
          <line x1={axisW} x2={width - 4} y1={yOf(0)} y2={yOf(0)} stroke="#505a5f" />
        </svg>
        {hy != null && (
          <div
            className="pointer-events-none absolute z-10 min-w-[11rem] border border-[#0b0c0c] bg-white p-2 text-sm shadow"
            style={{ left: Math.min(width - 190, Math.max(0, axisW + slot * hover! + slot / 2 - 90)), top: 0 }}
            role="status"
          >
            <p className="font-bold">{hy}</p>
            {used.map((s) => {
              const c = cell(hy, s.id);
              return c.records ? (
                <p key={s.id} className="flex justify-between gap-3">
                  <span>{s.label}</span>
                  <span className="font-bold">{fullMoney(c.amount)}</span>
                </p>
              ) : null;
            })}
            <p className="mt-1 border-t border-[#b1b4b6] pt-1">Total stated: {fullMoney(totals[hover!])}</p>
          </div>
        )}
      </div>
      <figcaption className="mt-1 text-xs text-[#505a5f]">{caption}. Amounts as stated in each record, added up per year.</figcaption>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer font-bold">Show these figures as a table</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="min-w-full border-collapse text-left">
            <thead>
              <tr>
                <th className="border-b border-[#b1b4b6] py-1 pr-3">Year</th>
                {used.map((s) => (
                  <th key={s.id} className="border-b border-[#b1b4b6] py-1 pr-3">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {years.map((y) => (
                <tr key={y}>
                  <th scope="row" className="py-1 pr-3 font-normal">
                    {y}
                  </th>
                  {used.map((s) => {
                    const c = cell(y, s.id);
                    return (
                      <td key={s.id} className="py-1 pr-3">
                        {c.records ? `${fullMoney(c.amount)} (${c.records} ${c.records === 1 ? "record" : "records"})` : "–"}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
