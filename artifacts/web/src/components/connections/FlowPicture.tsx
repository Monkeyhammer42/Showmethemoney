import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowLeft, ArrowRight, ChevronRight, Loader2 } from "lucide-react";
import {
  fetchConnections,
  formatAmount,
  nodeHref,
  groupHeading,
  linkGroup,
  recordWord,
  type ConnectionLink,
  type ConnectionNode,
  type LinkGroup,
} from "@/lib/connections";
import { LinkFacts, NodeMeta, NodeName, PossibleDuplicateTag } from "./LinkFacts";

const FETCH_LIMIT = 500;
const SHOW_FIRST = 15;

/**
 * Flow picture. The chosen name sits in the middle. Names that gave to it, or hold
 * shares or a role in it, are on the left with arrows pointing in. Names it gave to,
 * or holds shares or a role in, are on the right with arrows pointing out. On a
 * phone the same thing reads top to bottom. Choose any name to see the records, then
 * move the middle to it and keep going.
 */
export function FlowPicture({ start }: { start: ConnectionNode }) {
  const [trail, setTrail] = React.useState<ConnectionNode[]>([start]);
  React.useEffect(() => setTrail([start]), [start.key]);
  const centre = trail[trail.length - 1];
  const prev = trail.length > 1 ? trail[trail.length - 2] : null;

  const q = useQuery({
    queryKey: ["connections", centre.key, 0, FETCH_LIMIT],
    queryFn: () => fetchConnections(centre.key, 0, FETCH_LIMIT),
    staleTime: 5 * 60_000,
  });

  const [selected, setSelected] = React.useState<string | null>(null);
  React.useEffect(() => setSelected(null), [centre.key]);

  const follow = (n: ConnectionNode) => {
    setTrail((t) => [...t, n]);
    requestAnimationFrame(() => document.getElementById("flow-centre")?.scrollIntoView({ block: "nearest" }));
  };

  const links = q.data?.links ?? [];
  const byGroup: Record<LinkGroup, ConnectionLink[]> = { in: [], out: [], both: [], none: [] };
  for (const l of links) byGroup[linkGroup(l)].push(l);
  const counts = q.data?.groups ?? { in: byGroup.in.length, out: byGroup.out.length, both: byGroup.both.length, none: byGroup.none.length };
  const prevLink = prev ? links.find((l) => l.node.key === prev.key) : undefined;

  // Lines with arrowheads (wide screens only): left cards -> middle, middle -> right cards.
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const [lines, setLines] = React.useState<{ d: string; on: boolean }[]>([]);
  const [shown, setShown] = React.useState({ in: SHOW_FIRST, out: SHOW_FIRST });
  React.useEffect(() => setShown({ in: SHOW_FIRST, out: SHOW_FIRST }), [centre.key]);

  React.useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const draw = () => {
      const mid = wrap.querySelector<HTMLElement>("[data-flow-centre]");
      if (!mid || !window.matchMedia("(min-width: 768px)").matches) {
        setLines([]);
        return;
      }
      const base = wrap.getBoundingClientRect();
      const c = mid.getBoundingClientRect();
      const cy = c.top + c.height / 2 - base.top;
      const out: { d: string; on: boolean }[] = [];
      wrap.querySelectorAll<HTMLElement>("[data-flow-side]").forEach((el) => {
        const r = el.getBoundingClientRect();
        const y = r.top + Math.min(r.height / 2, 26) - base.top;
        const on = el.dataset.flowKey === selected;
        if (el.dataset.flowSide === "in") {
          const x1 = r.right - base.left;
          const x2 = c.left - base.left - 4;
          const mx = (x1 + x2) / 2;
          out.push({ d: `M${x1},${y} C${mx},${y} ${mx},${cy} ${x2},${cy}`, on });
        } else {
          const x1 = c.right - base.left;
          const x2 = r.left - base.left - 4;
          const mx = (x1 + x2) / 2;
          out.push({ d: `M${x1},${cy} C${mx},${cy} ${mx},${y} ${x2},${y}`, on });
        }
      });
      setLines(out);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(wrap);
    window.addEventListener("scroll", draw, { passive: true });
    return () => {
      ro.disconnect();
      window.removeEventListener("scroll", draw);
    };
  }, [q.data, selected, shown, centre.key]);

  const card = (l: ConnectionLink, side: LinkGroup) => (
    <FlowCard
      key={l.node.key}
      link={l}
      side={side}
      centre={centre}
      open={selected === l.node.key}
      onToggle={() => setSelected((s) => (s === l.node.key ? null : l.node.key))}
      onFollow={() => follow(l.node)}
      inTrail={trail.some((t) => t.key === l.node.key)}
    />
  );

  const sideList = (g: "in" | "out") => {
    const list = byGroup[g];
    const head = groupHeading(g, centre.name);
    return (
      <section aria-labelledby={`flow-${g}`} className="min-w-0">
        <h3 id={`flow-${g}`} className="flex items-center gap-2 text-base font-bold break-words">
          {g === "in" ? (
            <ArrowRight className="h-5 w-5 shrink-0 text-[#1d70b8]" aria-hidden="true" />
          ) : (
            <ArrowLeft className="h-5 w-5 shrink-0 rotate-180 text-[#1d70b8]" aria-hidden="true" />
          )}
          <span>
            {head.title} ({counts[g]})
          </span>
        </h3>
        <p className="mb-2 text-xs text-[#505a5f]">{head.help}</p>
        {list.length === 0 ? (
          <p className="text-sm text-[#505a5f]">None in the published records.</p>
        ) : (
          <ul className="space-y-2">{list.slice(0, shown[g]).map((l) => card(l, g))}</ul>
        )}
        {list.length > shown[g] && (
          <button type="button" className="btn-bevel mt-2 !py-1 text-sm" onClick={() => setShown((s) => ({ ...s, [g]: list.length }))}>
            Show all {list.length}
          </button>
        )}
        {counts[g] > list.length && (
          <p className="mt-1 text-xs text-[#505a5f]">
            Showing {list.length} of {counts[g]}. Use the list view to see the rest.
          </p>
        )}
      </section>
    );
  };

  return (
    <div className="space-y-4">
      {trail.length > 1 && (
        <nav aria-label="Your path so far" className="border border-[#b1b4b6] bg-white p-3 text-sm">
          <span className="font-bold">Your path: </span>
          <ol className="inline">
            {trail.map((n, i) => (
              <li key={n.key + i} className="inline">
                {i > 0 && <ChevronRight className="mx-1 inline h-4 w-4 text-[#505a5f]" aria-hidden="true" />}
                {i < trail.length - 1 ? (
                  <button type="button" className="link underline" onClick={() => setTrail((t) => t.slice(0, i + 1))}>
                    {n.name}
                  </button>
                ) : (
                  <span aria-current="step" className="font-bold">
                    {n.name}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </nav>
      )}

      {prev && prevLink && (
        <div className="border-l-4 border-[#1d70b8] bg-white p-3">
          <p className="mb-1 text-sm font-bold">How {prev.name} and {centre.name} are linked</p>
          <LinkFacts step={prevLink} from={centre} to={prev} />
        </div>
      )}

      {q.isLoading && (
        <p className="flex items-center gap-2 text-sm text-[#505a5f]" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading the links of {centre.name}…
        </p>
      )}
      {q.isError && (
        <p className="text-sm text-[#942514]" role="alert">
          Could not load the links of {centre.name}.
        </p>
      )}

      {q.data && (
        <>
          <div ref={wrapRef} className="relative grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(10rem,14rem)_minmax(0,1fr)] md:gap-12">
            <svg className="pointer-events-none absolute inset-0 hidden h-full w-full overflow-visible md:block" aria-hidden="true">
              <defs>
                <marker id="flow-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M0,0 L10,5 L0,10 z" fill="#1d70b8" />
                </marker>
                <marker id="flow-arrow-grey" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M0,0 L10,5 L0,10 z" fill="#6f777b" />
                </marker>
              </defs>
              {lines.map((l, i) => (
                <path
                  key={i}
                  d={l.d}
                  fill="none"
                  stroke={l.on ? "#1d70b8" : "#6f777b"}
                  strokeWidth={l.on ? 3 : 1.25}
                  markerEnd={`url(#${l.on ? "flow-arrow" : "flow-arrow-grey"})`}
                />
              ))}
            </svg>

            {sideList("in")}

            <div className="order-first md:order-none md:self-start md:sticky md:top-4 md:mt-16" id="flow-centre">
              <div data-flow-centre className="relative z-10 border-4 border-[#1d70b8] bg-white p-3 text-center shadow-sm">
                <NodeName node={centre} className="link block text-lg font-bold break-words" />
                <NodeMeta node={centre} />
                <p className="mt-1 text-xs text-[#505a5f]">{q.data.total === 1 ? "1 link" : `${q.data.total} links`}</p>
              </div>
            </div>

            {sideList("out")}
          </div>

          {(["both", "none"] as const).map((g) =>
            byGroup[g].length ? (
              <section key={g} aria-labelledby={`flow-${g}`} className="border-t border-[#b1b4b6] pt-4">
                <h3 id={`flow-${g}`} className="text-base font-bold">
                  {groupHeading(g, centre.name).title} ({counts[g]})
                </h3>
                <p className="mb-2 text-xs text-[#505a5f]">{groupHeading(g, centre.name).help}</p>
                <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{byGroup[g].map((l) => card(l, g))}</ul>
              </section>
            ) : null,
          )}

          <p className="text-xs text-[#505a5f]">
            An arrow shows which way the published record says money, a gift, support, shares or a role went. It does not suggest that one
            thing caused another, or any wrongdoing. Dashed borders mark inferred links (matched by name only).
          </p>
        </>
      )}
    </div>
  );
}

function FlowCard({
  link,
  side,
  centre,
  open,
  onToggle,
  onFollow,
  inTrail,
}: {
  link: ConnectionLink;
  side: LinkGroup;
  centre: ConnectionNode;
  open: boolean;
  onToggle: () => void;
  onFollow: () => void;
  inTrail: boolean;
}) {
  const id = React.useId();
  const flows = (link.flows ?? []).filter((f) => side === "both" || side === "none" || f.direction === side);
  // Each kind of link as a short sentence, so the direction is in words, not only in the arrows.
  const sentences = (flows.length ? flows : link.flows ?? []).map((f) => {
    const amt = formatAmount(f.amount);
    const tail = `${f.count > 1 ? ` (${f.count} records)` : ""}${amt ? ` · ${amt}` : ""}`;
    if (f.direction === "in" && f.verb) return `${f.verb[0].toUpperCase()}${f.verb.slice(1)} ${centre.name}${tail}`;
    if (f.direction === "out" && f.verb) return `${centre.name} ${f.verb} this${tail}`;
    return `Named together: ${f.label}${tail}`;
  });
  return (
    <li
      data-flow-side={side === "in" || side === "out" ? side : undefined}
      data-flow-key={link.node.key}
      className={
        "relative z-10 bg-white border min-w-0 " +
        (open ? "border-2 border-[#1d70b8]" : link.inferred ? "border-dashed border-[#6f4d00]" : "border-[#b1b4b6]")
      }
    >
      <button type="button" className="w-full p-2 text-left hover:bg-[#f3f2f1] min-h-[44px]" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <span className="block font-bold break-words">{link.node.name}</span>
        {sentences.length ? (
          sentences.map((t) => (
            <span key={t} className="block text-sm text-[#0b0c0c] break-words">
              {t}
            </span>
          ))
        ) : (
          <span className="block text-sm break-words">{link.how.join(", ")}</span>
        )}
        <span className="block text-xs text-[#505a5f]">
          {recordWord(link.recordCount)}
          {link.inferred ? " · inferred (name match only)" : ""}
          {link.otherLinks > 0 ? ` · ${link.otherLinks} more link${link.otherLinks === 1 ? "" : "s"}` : ""}
        </span>
      </button>
      {open && (
        <div id={id} className="space-y-2 border-t border-[#b1b4b6] p-2">
          <p className="flex flex-wrap items-baseline gap-x-2">
            <NodeMeta node={link.node} />
            {nodeHref(link.node) && (
              <Link href={nodeHref(link.node)!} className="link text-sm">
                Open the profile of {link.node.name}
              </Link>
            )}
          </p>
          {link.possibleDuplicates.length > 0 && <PossibleDuplicateTag names={link.possibleDuplicates} />}
          <LinkFacts step={link} from={centre} to={link.node} />
          {link.otherLinks > 0 && !inTrail && (
            <button type="button" className="btn-bevel !py-1 text-sm" onClick={onFollow}>
              Put {link.node.name} in the middle <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          {inTrail && <p className="text-xs text-[#505a5f]">Already on your path.</p>}
        </div>
      )}
    </li>
  );
}
