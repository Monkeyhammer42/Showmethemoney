import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { fetchConnections, formatAmount, type ConnectionNode } from "@/lib/connections";

const SHOW_FIRST = 40;
const SLOT = 24; // minimum height per name, so labels never overlap
const W = 960;

type Band = { node: ConnectionNode; amount: number; labels: string[] };

/**
 * Money flow chart: stated amounts going to the chosen name (left) and from it (right).
 * Each band's thickness is the total amount stated in the records. Names are A to Z.
 */
export function MoneyFlow({ start, onFollow }: { start: ConnectionNode; onFollow: (n: ConnectionNode) => void }) {
  const q = useQuery({
    queryKey: ["connections", start.key, 0, 500],
    queryFn: () => fetchConnections(start.key, 0, 500),
    staleTime: 5 * 60_000,
  });
  const [all, setAll] = React.useState(false);
  React.useEffect(() => setAll(false), [start.key]);

  if (q.isLoading)
    return (
      <p className="flex items-center gap-2 text-sm text-[#505a5f]" role="status">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
      </p>
    );
  if (q.isError || !q.data) return <p className="text-sm text-[#942514]" role="alert">Could not load the links.</p>;

  const ins: Band[] = [];
  const outs: Band[] = [];
  let noAmount = 0;
  for (const l of q.data.links) {
    let i = 0;
    let o = 0;
    const li: string[] = [];
    const lo: string[] = [];
    for (const f of l.flows ?? []) {
      if (f.amount == null || f.amount <= 0) continue;
      if (f.direction === "in") (i += f.amount), li.push(f.label);
      if (f.direction === "out") (o += f.amount), lo.push(f.label);
    }
    if (i > 0) ins.push({ node: l.node, amount: i, labels: li });
    if (o > 0) outs.push({ node: l.node, amount: o, labels: lo });
    if (i === 0 && o === 0) noAmount++;
  }
  const byName = (a: Band, b: Band) => a.node.name.localeCompare(b.node.name);
  ins.sort(byName);
  outs.sort(byName);
  const shownIn = all ? ins : ins.slice(0, SHOW_FIRST);
  const shownOut = all ? outs : outs.slice(0, SHOW_FIRST);
  const totalIn = ins.reduce((s, b) => s + b.amount, 0);
  const totalOut = outs.reduce((s, b) => s + b.amount, 0);

  if (!ins.length && !outs.length) {
    return (
      <p className="text-sm text-[#3f474b]">
        None of the records linked to {start.name} state an amount, so there is nothing to draw. The Picture, Table and Timeline views still show every link.
      </p>
    );
  }

  // Layout. Each side gets slots tall enough for its label; bands meet the middle bar stacked in the same order.
  const sideH = (bands: Band[]) => bands.length * SLOT;
  const H = Math.max(sideH(shownIn), sideH(shownOut), 160) + 40;
  const shownTotalIn = shownIn.reduce((s, b) => s + b.amount, 0);
  const shownTotalOut = shownOut.reduce((s, b) => s + b.amount, 0);
  const maxSide = Math.max(shownTotalIn, shownTotalOut);
  const barH = Math.min(H - 40, Math.max(120, H * 0.6));
  const scale = barH / maxSide; // pixels per pound in the middle bar
  const barTop = (H - barH) / 2;
  const mid = { x1: W / 2 - 14, x2: W / 2 + 14 };
  const xIn = 300;
  const xOut = W - 300;

  const bandPaths = (bands: Band[], side: "in" | "out") => {
    const total = bands.reduce((s, b) => s + b.amount, 0);
    let stack = barTop + (barH - total * scale) / 2;
    const top0 = (H - bands.length * SLOT) / 2;
    return bands.map((b, i) => {
      const t = Math.max(1.5, b.amount * scale);
      const slotMid = top0 + i * SLOT + SLOT / 2;
      const outerTop = slotMid - Math.min(t, SLOT - 2) / 2;
      const outerH = Math.min(t, SLOT - 2);
      const innerTop = stack;
      stack += b.amount * scale;
      const [xa, xb] = side === "in" ? [xIn, mid.x1] : [mid.x2, xOut];
      const [ya1, ha] = side === "in" ? [outerTop, outerH] : [innerTop, t];
      const [yb1, hb] = side === "in" ? [innerTop, t] : [outerTop, outerH];
      const mx = (xa + xb) / 2;
      const d = `M${xa},${ya1} C${mx},${ya1} ${mx},${yb1} ${xb},${yb1} L${xb},${yb1 + hb} C${mx},${yb1 + hb} ${mx},${ya1 + ha} ${xa},${ya1 + ha} Z`;
      return { b, d, slotMid };
    });
  };

  const left = bandPaths(shownIn, "in");
  const right = bandPaths(shownOut, "out");
  const clip = (s: string, n = 34) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

  return (
    <div className="space-y-3">
      <p className="text-sm text-[#3f474b]">
        Left: amounts stated as going <strong>to {start.name}</strong> ({formatAmount(totalIn)} in total). Right: amounts stated as going <strong>from {start.name}</strong> (
        {formatAmount(totalOut)} in total). The thicker the band, the larger the amount in the records. Names are A to Z.
      </p>
      <div className="overflow-x-auto border border-[#b1b4b6] bg-white" tabIndex={0} role="region" aria-label="Money flow chart. Scroll sideways on small screens. The same figures are in the list below the chart.">
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block min-w-[720px] max-w-none" role="img" aria-label={`Money flow chart for ${start.name}`}>
          {left.map(({ b, d }) => (
            <path key={"i" + b.node.key} d={d} fill="#1d70b8" fillOpacity={0.35} stroke="#1d70b8" strokeOpacity={0.6} strokeWidth={0.5} />
          ))}
          {right.map(({ b, d }) => (
            <path key={"o" + b.node.key} d={d} fill="#00703c" fillOpacity={0.35} stroke="#00703c" strokeOpacity={0.6} strokeWidth={0.5} />
          ))}
          <rect x={mid.x1} y={barTop} width={mid.x2 - mid.x1} height={barH} fill="#0b0c0c" />
          <text x={W / 2} y={barTop - 10} textAnchor="middle" fontSize={14} fontWeight={700} fill="#0b0c0c">
            {clip(start.name, 40)}
          </text>
          {left.map(({ b, slotMid }) => (
            <g key={"li" + b.node.key} className="cursor-pointer" onClick={() => onFollow(b.node)}>
              <title>{`${b.node.name}: ${formatAmount(b.amount)} (${b.labels.join(", ")})`}</title>
              <text x={xIn - 6} y={slotMid + 4} textAnchor="end" fontSize={12} fill="#0b0c0c">
                {clip(b.node.name)} · {formatAmount(b.amount)}
              </text>
            </g>
          ))}
          {right.map(({ b, slotMid }) => (
            <g key={"ro" + b.node.key} className="cursor-pointer" onClick={() => onFollow(b.node)}>
              <title>{`${b.node.name}: ${formatAmount(b.amount)} (${b.labels.join(", ")})`}</title>
              <text x={xOut + 6} y={slotMid + 4} textAnchor="start" fontSize={12} fill="#0b0c0c">
                {clip(b.node.name)} · {formatAmount(b.amount)}
              </text>
            </g>
          ))}
        </svg>
      </div>
      {(ins.length > SHOW_FIRST || outs.length > SHOW_FIRST) && (
        <button type="button" className="btn-bevel !py-1 text-sm" onClick={() => setAll((a) => !a)}>
          {all ? `Show the first ${SHOW_FIRST} on each side` : `Show all (${ins.length} going to, ${outs.length} going from)`}
        </button>
      )}
      {noAmount > 0 && <p className="text-xs text-[#505a5f]">{noAmount} other links have no amount stated, so they are not drawn. They are in the Picture, Table and Timeline views.</p>}
      <details className="border border-[#b1b4b6] bg-white p-3 text-sm">
        <summary className="cursor-pointer font-bold">The same figures as a list (and to move along)</summary>
        <div className="mt-2 grid gap-4 md:grid-cols-2">
          {(
            [
              [`Going to ${start.name}`, ins],
              [`Going from ${start.name}`, outs],
            ] as const
          ).map(([title, list]) => (
            <div key={title}>
              <h4 className="font-bold">{title}</h4>
              {list.length === 0 ? (
                <p className="text-[#505a5f]">None with an amount.</p>
              ) : (
                <ul className="mt-1 space-y-1">
                  {list.map((b) => (
                    <li key={b.node.key} className="flex flex-wrap justify-between gap-x-3">
                      <button type="button" className="link text-left underline" onClick={() => onFollow(b.node)}>
                        {b.node.name}
                      </button>
                      <span className="tabular-nums">
                        {formatAmount(b.amount)} <span className="text-xs text-[#505a5f]">({b.labels.join(", ")})</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      </details>
      <p className="text-xs text-[#505a5f]">Amounts are as stated in the published records. A band shows that money is recorded as moving; it does not suggest that one thing caused another, or any wrongdoing.</p>
    </div>
  );
}
