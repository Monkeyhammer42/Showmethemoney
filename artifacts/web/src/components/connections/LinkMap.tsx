import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { fetchConnections, formatAmount, linkGroup, nodeHref, type ConnectionLink, type LinkGroup } from "@/lib/connections";

const GROUP: Record<LinkGroup, { label: (n: string) => string; color: string }> = {
  in: { label: (n) => `Going to ${n} (gave money, gifts or support to it, or hold a role or shares in it)`, color: "#257de0" },
  out: { label: (n) => `Going from ${n} (it gave to these, or holds a role or shares in them)`, color: "#f47230" },
  both: { label: () => "Both ways", color: "#6a4ce2" },
  none: { label: () => "Named in the same records", color: "#505a5f" },
};
const ORDER: LinkGroup[] = ["in", "both", "out", "none"];

/**
 * A small picture of one name's links: the name in the middle, linked names around it.
 * Arrows show which way the records go; thicker lines mean more records; dashed lines are
 * matched by name only. Every name is a link to its page. The full list is underneath.
 */
export function LinkMap({ rootKey, name }: { rootKey: string; name: string }) {
  const [, navigate] = useLocation();
  const wrap = React.useRef<HTMLDivElement>(null);
  const [width, setWidth] = React.useState(760);
  React.useEffect(() => {
    if (!wrap.current) return;
    const ro = new ResizeObserver((e) => setWidth(Math.max(280, Math.floor(e[0].contentRect.width))));
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);
  const q = useQuery({
    queryKey: ["connections", rootKey, 0, 500],
    queryFn: () => fetchConnections(rootKey, 0, 500),
    staleTime: 5 * 60_000,
  });
  const [hover, setHover] = React.useState<string | null>(null);

  const links = q.data?.links ?? [];
  const total = q.data?.total ?? links.length;
  return <div ref={wrap} className="min-w-0">{q.data && links.length > 0 ? Drawing() : null}</div>;

  function Drawing() {

  const phone = width < 560;
  const max = phone ? 10 : 20;
  // The links with the most records are drawn; ties A to Z. Everything is in the list below.
  const picked = [...links]
    .sort((a, b) => b.recordCount - a.recordCount || a.node.name.localeCompare(b.node.name))
    .slice(0, max)
    .sort((a, b) => ORDER.indexOf(linkGroup(a)) - ORDER.indexOf(linkGroup(b)) || a.node.name.localeCompare(b.node.name));

  // On a phone the labels need room at both sides, so the ring is smaller and the picture only as tall as it needs.
  const R = phone ? Math.max(60, Math.min(width / 2 - 100, 150)) : Math.min(width / 2 - 190, 190);
  const H = phone ? 2 * R + 70 : 460;
  const cx = width / 2;
  const cy = phone ? H / 2 + 12 : H / 2;
  const dot = phone ? 14 : 28;
  const maxRec = Math.max(...picked.map((l) => l.recordCount), 1);
  const labelChars = phone ? 12 : 26;
  const cut = (s: string) => (s.length > labelChars ? s.slice(0, labelChars - 1) : s);
  const more = (s: string) => s.length > labelChars;
  const nodes = picked.map((l, i) => {
    const a = -Math.PI / 2 + (i / picked.length) * Math.PI * 2;
    return { l, a, x: cx + Math.cos(a) * R, y: cy + Math.sin(a) * R, g: linkGroup(l) };
  });
  const groupsHere = ORDER.filter((g) => nodes.some((n) => n.g === g));
  const facts = (l: ConnectionLink) =>
    `${l.node.name}: ${l.recordCount} ${l.recordCount === 1 ? "record" : "records"}${l.amount ? `, ${formatAmount(l.amount)} stated` : ""}${l.inferred ? ", matched by name only" : ""}`;

  return (
    <figure className="mb-5 min-w-0 border border-[#b1b4b6] bg-white p-3">
      <div>
        <svg width={width} height={H} role="group" aria-label={`Picture of ${picked.length} of the ${total} links of ${name}. Each name is listed below.`} className="block">
          <defs>
            {ORDER.map((g) => (
              <marker key={g} id={`lm-arrow-${g}`} viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth={phone ? 14 : 16} markerHeight={phone ? 14 : 16} orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill={GROUP[g].color} />
              </marker>
            ))}
          </defs>
          {nodes.map(({ l, x, y, g }) => {
            const w = 1.5 + (Math.log(1 + l.recordCount) / Math.log(1 + maxRec)) * 4;
            const on = hover === l.node.key;
            // Stop short of the circles so the arrowheads show.
            const dx = x - cx;
            const dy = y - cy;
            const d = Math.hypot(dx, dy) || 1;
            const sx = cx + (dx / d) * (dot + 2);
            const sy = cy + (dy / d) * (dot + 2);
            const ex = x - (dx / d) * 11;
            const ey = y - (dy / d) * 11;
            const [x1, y1, x2, y2] = g === "in" ? [ex, ey, sx, sy] : [sx, sy, ex, ey];
            return (
              <line
                key={l.node.key}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={GROUP[g].color}
                strokeOpacity={hover && !on ? 0.25 : 0.85}
                strokeWidth={w}
                strokeDasharray={l.inferred ? "6 4" : undefined}
                markerEnd={g === "none" ? undefined : `url(#lm-arrow-${g})`}
                markerStart={g === "both" ? `url(#lm-arrow-${g})` : undefined}
              />
            );
          })}
          <circle cx={cx} cy={cy} r={dot} fill="#0b0c0c" />
          <text x={cx} y={phone ? 16 : cy + 46} textAnchor="middle" fontSize="13" fontWeight="700" fill="#0b0c0c">
            {name.length > 44 ? name.slice(0, 43) : name}
            {name.length > 44 && <tspan aria-hidden="true">…</tspan>}
          </text>
          {nodes.map(({ l, a, x, y, g }) => {
            const href = nodeHref(l.node);
            const right = Math.cos(a) >= 0;
            const lx = x + (right ? 14 : -14);
            const ly = y + 4;
            const body = (
              <g
                onMouseEnter={() => setHover(l.node.key)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(l.node.key)}
                onBlur={() => setHover(null)}
              >
                <title>{facts(l)}</title>
                <text x={lx} y={ly} className="sr-only">{facts(l)}</text>
                <circle cx={x} cy={y} r={9} fill="#ffffff" stroke={GROUP[g].color} strokeWidth={3} strokeDasharray={l.inferred ? "4 3" : undefined} />
                <text aria-hidden="true" x={lx} y={ly} textAnchor={right ? "start" : "end"} fontSize={phone ? 11 : 12} fill="#0b0c0c" fontWeight={hover === l.node.key ? 700 : 400} className={href ? "underline" : undefined}>
                  {cut(l.node.name)}
                  {more(l.node.name) && <tspan aria-hidden="true">…</tspan>}
                </text>
              </g>
            );
            return href ? (
              <a
                key={l.node.key}
                href={href}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(href);
                }}
              >
                {body}
              </a>
            ) : (
              <g key={l.node.key}>{body}</g>
            );
          })}
        </svg>
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-label="Key">
        {groupsHere.map((g) => (
          <li key={g} className="flex items-center gap-1.5">
            <svg width="26" height="10" aria-hidden="true">
              <line x1="1" y1="5" x2="25" y2="5" stroke={GROUP[g].color} strokeWidth="3" />
            </svg>
            {GROUP[g].label(name)}
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <svg width="26" height="10" aria-hidden="true">
            <line x1="1" y1="5" x2="25" y2="5" stroke="#505a5f" strokeWidth="3" strokeDasharray="6 4" />
          </svg>
          Matched by name only
        </li>
      </ul>
      <figcaption className="mt-1 text-xs text-[#505a5f]">
        {picked.length < total
          ? `The ${picked.length} links with the most records, of ${total}. All of them are listed below.`
          : `All ${total} links.`}{" "}
        Thicker lines mean more records. Choose a name to open its page. A link shows that a record exists; it does not suggest cause or wrongdoing.
      </figcaption>
    </figure>
  );
  }
}
