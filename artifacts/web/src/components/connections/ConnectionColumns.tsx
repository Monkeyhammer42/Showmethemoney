import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, X } from "lucide-react";
import { fetchConnections, PAGE_SIZE, type ConnectionLink, type ConnectionNode } from "@/lib/connections";
import { LinkFacts, NodeMeta, NodeName, PossibleDuplicateTag, InferredTag } from "./LinkFacts";

/**
 * Expand-as-you-go picture. Column 1 is the starting name; pressing a name in any
 * column opens its links in the next column. The opened chain is highlighted and
 * joined by lines; the panel on the right shows the records behind the chosen link.
 */
export function ConnectionColumns({ start }: { start: ConnectionNode }) {
  // chain[i] is the link opened in column i+1 (column 0 is the start).
  const [chain, setChain] = React.useState<ConnectionLink[]>([]);
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const cardRefs = React.useRef(new Map<string, HTMLElement>());
  const [lines, setLines] = React.useState<{ x1: number; y1: number; x2: number; y2: number; on: boolean }[]>([]);
  const [visibleByCol, setVisibleByCol] = React.useState<Record<number, string[]>>({});

  React.useEffect(() => setChain([]), [start.key]);

  const columnKeys = [start.key, ...chain.map((l) => l.node.key)];
  const ancestors = new Set(columnKeys);

  const choose = (col: number, link: ConnectionLink) => {
    setChain((c) => (c[col]?.node.key === link.node.key ? c.slice(0, col) : [...c.slice(0, col), link]));
  };

  const reportVisible = React.useCallback((col: number, keys: string[]) => {
    setVisibleByCol((v) => (v[col]?.join() === keys.join() ? v : { ...v, [col]: keys }));
  }, []);

  // Draw a line from each opened card to every card in the next column.
  React.useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const draw = () => {
      const base = wrap.getBoundingClientRect();
      const out: typeof lines = [];
      columnKeys.forEach((fromKey, col) => {
        const fromEl = cardRefs.current.get(`${col}:${fromKey}`);
        if (!fromEl) return;
        const a = fromEl.getBoundingClientRect();
        for (const toKey of visibleByCol[col] ?? []) {
          const toEl = cardRefs.current.get(`${col + 1}:${toKey}`);
          if (!toEl) continue;
          const b = toEl.getBoundingClientRect();
          out.push({
            x1: a.right - base.left + wrap.scrollLeft,
            y1: a.top + a.height / 2 - base.top + wrap.scrollTop,
            x2: b.left - base.left + wrap.scrollLeft,
            y2: b.top + Math.min(b.height / 2, 28) - base.top + wrap.scrollTop,
            on: chain[col]?.node.key === toKey,
          });
        }
      });
      setLines(out);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(wrap);
    wrap.addEventListener("scroll", draw, { passive: true });
    const cols = wrap.querySelectorAll("[data-col-scroll]");
    cols.forEach((c) => c.addEventListener("scroll", draw, { passive: true }));
    return () => {
      ro.disconnect();
      wrap.removeEventListener("scroll", draw);
      cols.forEach((c) => c.removeEventListener("scroll", draw));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chain, visibleByCol, start.key]);

  // Keep the newest column in view.
  React.useEffect(() => {
    const wrap = wrapRef.current;
    if (wrap) wrap.scrollTo({ left: wrap.scrollWidth, behavior: "smooth" });
  }, [chain.length]);

  const selected = chain[chain.length - 1];
  const selectedFrom = chain.length > 1 ? chain[chain.length - 2].node : start;
  const setRef = (id: string) => (el: HTMLElement | null) => {
    if (el) cardRefs.current.set(id, el);
    else cardRefs.current.delete(id);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div ref={wrapRef} className="relative overflow-x-auto border border-[#b1b4b6] bg-[#f7f6f0]" tabIndex={0} aria-label="Connection picture. Scroll sideways to see every step.">
        <svg className="pointer-events-none absolute left-0 top-0" width="100%" height="100%" style={{ overflow: "visible" }} aria-hidden="true">
          {lines.map((l, i) => {
            const mx = (l.x1 + l.x2) / 2;
            return (
              <path
                key={i}
                d={`M${l.x1},${l.y1} C${mx},${l.y1} ${mx},${l.y2} ${l.x2},${l.y2}`}
                fill="none"
                stroke={l.on ? "#1d70b8" : "#b1b4b6"}
                strokeWidth={l.on ? 3 : 1}
              />
            );
          })}
        </svg>
        <ol className="relative flex min-h-[420px] gap-10 p-4" aria-label="Steps">
          <li className="w-60 shrink-0">
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-[#505a5f]">Start</h3>
            <div ref={setRef(`0:${start.key}`)} className="border-2 border-[#1d70b8] bg-white p-3">
              <NodeName node={start} />
              <div>
                <NodeMeta node={start} />
              </div>
            </div>
          </li>
          {columnKeys.map((key, col) => (
            <Column
              key={`${col}:${key}`}
              col={col}
              nodeKey={key}
              nodeName={col === 0 ? start.name : chain[col - 1].node.name}
              parentKey={col === 0 ? null : columnKeys[col - 1]}
              ancestors={ancestors}
              openKey={chain[col]?.node.key ?? null}
              onChoose={(l) => choose(col, l)}
              setRef={setRef}
              reportVisible={reportVisible}
            />
          ))}
        </ol>
      </div>

      <aside className="border border-[#b1b4b6] bg-white p-4 lg:sticky lg:top-4 self-start" aria-live="polite">
        <h3 className="text-base font-bold">Selected link</h3>
        {selected ? (
          <div className="mt-2 space-y-3">
            <p className="break-words text-sm">
              <NodeName node={selectedFrom} /> <span className="text-[#505a5f]">is linked to</span> <NodeName node={selected.node} />
            </p>
            {selected.possibleDuplicates.length > 0 && <PossibleDuplicateTag names={selected.possibleDuplicates} />}
            <LinkFacts step={selected} />
            <div>
              <h4 className="text-sm font-bold">Chain so far</h4>
              <ol className="mt-1 list-decimal pl-5 text-sm">
                <li className="break-words">{start.name}</li>
                {chain.map((l) => (
                  <li key={l.node.key} className="break-words">
                    {l.node.name} {l.inferred && <InferredTag />}
                  </li>
                ))}
              </ol>
            </div>
            <button type="button" className="btn-bevel !py-1 text-sm" onClick={() => setChain([])}>
              <X className="h-4 w-4" aria-hidden="true" /> Close all steps
            </button>
          </div>
        ) : (
          <p className="mt-2 text-sm text-[#3f474b]">Choose a name in the picture to see the records that link it, and to open its own links as the next step.</p>
        )}
        <p className="mt-4 text-xs text-[#505a5f]">
          A line only shows that a published record names both sides. It does not suggest that one thing caused another, or any wrongdoing.
        </p>
      </aside>
    </div>
  );
}

function Column({
  col,
  nodeKey,
  nodeName,
  parentKey,
  ancestors,
  openKey,
  onChoose,
  setRef,
  reportVisible,
}: {
  col: number;
  nodeKey: string;
  nodeName: string;
  parentKey: string | null;
  ancestors: Set<string>;
  openKey: string | null;
  onChoose: (l: ConnectionLink) => void;
  setRef: (id: string) => (el: HTMLElement | null) => void;
  reportVisible: (col: number, keys: string[]) => void;
}) {
  const [limit, setLimit] = React.useState(PAGE_SIZE);
  const q = useQuery({
    queryKey: ["connections", nodeKey, 0, limit],
    queryFn: () => fetchConnections(nodeKey, 0, limit),
    staleTime: 5 * 60_000,
    placeholderData: (prev) => prev,
  });
  const links = (q.data?.links ?? []).filter((l) => l.node.key !== parentKey);

  React.useEffect(() => {
    reportVisible(col, links.map((l) => l.node.key));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data, col]);

  const total = (q.data?.total ?? 0) - (parentKey ? 1 : 0);

  return (
    <li className="w-72 shrink-0">
      <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-[#505a5f] break-words">
        Step {col + 1}: linked to {nodeName}
        {q.data ? ` (${total})` : ""}
      </h3>
      {q.isLoading && (
        <p className="flex items-center gap-2 text-sm text-[#505a5f]" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
        </p>
      )}
      {q.isError && (
        <p className="text-sm text-[#942514]" role="alert">
          Could not load these links.
        </p>
      )}
      {q.data && links.length === 0 && <p className="text-sm text-[#505a5f]">No other links in the published records.</p>}
      <ul className="max-h-[560px] space-y-2 overflow-y-auto pr-1" data-col-scroll>
        {links.map((l) => {
          const isOpen = openKey === l.node.key;
          const repeat = ancestors.has(l.node.key) && !isOpen;
          return (
            <li key={l.node.key} ref={setRef(`${col + 1}:${l.node.key}`)}>
              <button
                type="button"
                onClick={() => onChoose(l)}
                disabled={repeat}
                aria-pressed={isOpen}
                className={
                  "w-full text-left p-2 bg-white border min-h-[44px] " +
                  (isOpen
                    ? "border-2 border-[#1d70b8] bg-[#e8f1f8]"
                    : l.inferred
                      ? "border-dashed border-[#6f4d00] hover:bg-[#f3f2f1]"
                      : "border-[#b1b4b6] hover:bg-[#f3f2f1]") +
                  (repeat ? " opacity-70 cursor-not-allowed" : "")
                }
              >
                <span className="block font-bold break-words">{l.node.name}</span>
                <span className="block text-xs text-[#3f474b] break-words">
                  {l.how.join(", ")}
                  {l.inferred ? " · inferred" : ""}
                </span>
                <span className="block text-xs text-[#505a5f]">
                  {repeat ? "Already in this chain" : l.otherLinks > 0 ? `${l.otherLinks} more link${l.otherLinks === 1 ? "" : "s"}` : "No further links"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {q.data && limit < q.data.total && (
        <button type="button" className="btn-bevel mt-2 !py-1 text-sm" onClick={() => setLimit((n) => n + PAGE_SIZE)}>
          Show more
        </button>
      )}
    </li>
  );
}
