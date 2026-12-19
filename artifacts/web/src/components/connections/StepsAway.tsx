import * as React from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import type { ConnectionNode } from "@/lib/connections";
import { NodeName } from "@/components/connections/LinkFacts";

type Degrees = {
  node: ConnectionNode;
  maxSteps: number;
  totalNames: number;
  reached: number;
  steps: { step: number; count: number; byType: { person: number; organisation: number; appg: number; officer: number } }[];
  widelyLinked: { node: ConnectionNode; links: number; step: number }[];
  widelyLinkedMore: number;
  wideLinks: number;
  avoided: ConnectionNode[];
};
type StepNames = { step: number; total: number; names: { node: ConnectionNode; chain: ConnectionNode[]; inferred: boolean }[] };

const TYPE_WORDS: [keyof Degrees["steps"][number]["byType"], string, string][] = [
  ["person", "person", "people"],
  ["organisation", "organisation", "organisations"],
  ["appg", "APPG", "APPGs"],
  ["officer", "company officer", "company officers"],
];
const n0 = (n: number) => n.toLocaleString("en-GB");

function qs(start: string, inferred: boolean, avoid: string[], noParties: boolean, extra: Record<string, string> = {}) {
  const p = new URLSearchParams({ from: start, includeInferred: inferred ? "true" : "false", noParties: noParties ? "true" : "false", ...extra });
  if (avoid.length) p.set("avoid", avoid.join(","));
  return p.toString();
}

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error("Could not work out the steps");
  return r.json();
}

/**
 * Names reached one step at a time from one name, up to 7 steps, through published records.
 * Counts and A–Z lists only: nothing is ranked, and each name shows one chain back to the start.
 */
export function StepsAway({ start, compact = false }: { start: ConnectionNode; compact?: boolean }) {
  const [inferred, setInferred] = React.useState(false);
  const [avoid, setAvoid] = React.useState<string[]>([]);
  const [noParties, setNoParties] = React.useState(true);
  const [open, setOpen] = React.useState<number | null>(null);
  const q = useQuery({
    queryKey: ["degrees", start.key, inferred, avoid.join(","), noParties],
    queryFn: () => getJson<Degrees>(`/api/connections/degrees?${qs(start.key, inferred, avoid, noParties)}`),
    staleTime: 5 * 60_000,
  });
  const d = q.data;
  const max = d ? Math.max(1, ...d.steps.map((s) => s.count)) : 1;
  const toggleAvoid = (k: string) => setAvoid((a) => (a.includes(k) ? a.filter((x) => x !== k) : [...a, k]));
  const lastStep = d ? Math.max(0, ...d.steps.filter((s) => s.count > 0).map((s) => s.step)) : 0;

  return (
    <section aria-labelledby={`steps-${start.key}`} className="space-y-4">
      <div>
        <h3 id={`steps-${start.key}`} className="text-lg font-bold">
          How far the links of {start.name} reach, step by step (up to 7)
        </h3>
        <p className="text-sm text-[#3f474b] max-w-3xl">
          Step 1 is the names linked directly to {start.name}. Step 2 is the names linked to those, and so on. Each name is counted once, at
          the first step it is reached. Political parties (organisations the Electoral Commission lists as a party) link to thousands of
          names, so the search does not go through them unless you choose to.
        </p>
      </div>

      {!compact && (
        <fieldset className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <legend className="sr-only">Options</legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-5 w-5" checked={noParties} onChange={(e) => setNoParties(e.target.checked)} />
            Don’t go through political parties
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-5 w-5" checked={inferred} onChange={(e) => setInferred(e.target.checked)} />
            Include inferred links (matched by name only)
          </label>
        </fieldset>
      )}

      {q.isLoading && (
        <p className="flex items-center gap-2 text-sm text-[#505a5f]" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Working out the steps…
        </p>
      )}
      {q.isError && (
        <p className="text-sm text-[#942514]" role="alert">
          Could not work out the steps.
        </p>
      )}

      {d && (
        <>
          <p className="text-sm" aria-live="polite">
            <strong>{n0(d.reached)}</strong> of the {n0(d.totalNames)} other names here can be reached within {lastStep || 7} step
            {lastStep === 1 ? "" : "s"}
            {inferred ? ", including links matched by name only" : ", using official links only"}
            {noParties ? ", not going through political parties" : ""}
            {d.avoided.length ? `, not going through ${d.avoided.map((a) => a.name).join(", ")}` : ""}.
          </p>
          <ol className="space-y-1">
            {d.steps.map((s) => {
              const parts = TYPE_WORDS.filter(([k]) => s.byType[k] > 0).map(([k, one, many]) => `${n0(s.byType[k])} ${s.byType[k] === 1 ? one : many}`);
              const label = `Step ${s.step}: ${n0(s.count)} ${s.count === 1 ? "name" : "names"}`;
              const isOpen = open === s.step;
              const bar = (
                <span className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="w-44 shrink-0 text-left font-bold sm:w-52">{label}</span>
                  <span className="hidden h-4 flex-1 bg-[#f3f2f1] sm:block" aria-hidden="true">
                    <span className="block h-4 rounded-r-[4px] bg-[#1d70b8]" style={{ width: s.count ? `${Math.max(0.6, (s.count / max) * 100)}%` : 0 }} />
                  </span>
                </span>
              );
              return (
                <li key={s.step} className="border-b border-[#e5e6e7] pb-1">
                  {s.count === 0 ? (
                    <p className="flex items-center gap-3 py-1 text-sm text-[#505a5f]">{bar}</p>
                  ) : compact ? (
                    <Link
                      href={`/connections?start=${encodeURIComponent(start.key)}&view=steps`}
                      className="flex w-full items-center gap-3 py-1 text-sm hover:bg-[#f3f2f1]"
                    >
                      {bar}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      className="flex w-full items-center gap-3 py-1 text-sm hover:bg-[#f3f2f1] focus-visible:outline-3"
                      aria-expanded={isOpen}
                      onClick={() => setOpen(isOpen ? null : s.step)}
                    >
                      {bar}
                      <span className="shrink-0 text-[#1d70b8] underline">{isOpen ? "Hide names" : "See names"}</span>
                    </button>
                  )}
                  {s.count > 0 && <p className="pl-0 text-xs text-[#505a5f] sm:pl-56">{parts.join(", ")}</p>}
                  {isOpen && !compact && <StepList start={start} step={s.step} inferred={inferred} avoid={avoid} noParties={noParties} />}
                </li>
              );
            })}
          </ol>
          {compact && (
            <p className="text-sm">
              <Link href={`/connections?start=${encodeURIComponent(start.key)}&view=steps`} className="link font-bold">
                See the names at each step, and how each one is reached
              </Link>
            </p>
          )}

          {!compact && (d.widelyLinked.length > 0 || d.avoided.length > 0) && (
            <fieldset className="border border-[#b1b4b6] bg-white p-3">
              <legend className="px-1 text-sm font-bold">Don’t go through these names</legend>
              <p className="mb-2 text-sm text-[#3f474b]">
                Some names are linked to hundreds of others, so almost everything is reached through them. Tick a name to stop the search
                going on through it. Listed A to Z: these are the names reached here with more than {n0(d.wideLinks)} links each.
              </p>
              <ul className="grid gap-1 sm:grid-cols-2">
                {[...d.avoided.filter((a) => !d.widelyLinked.some((w) => w.node.key === a.key)).map((node) => ({ node, links: 0, step: 0 })), ...d.widelyLinked].map((w) => (
                  <li key={w.node.key}>
                    <label className="flex items-start gap-2 text-sm">
                      <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={avoid.includes(w.node.key)} onChange={() => toggleAvoid(w.node.key)} />
                      <span>
                        {w.node.name}
                        {w.links > 0 && <span className="text-[#505a5f]"> – {n0(w.links)} links, reached at step {w.step}</span>}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              {d.widelyLinkedMore > 0 && <p className="mt-2 text-xs text-[#505a5f]">And {n0(d.widelyLinkedMore)} more, not listed.</p>}
              {avoid.length > 0 && (
                <button type="button" className="btn-bevel mt-2 !py-1 text-sm" onClick={() => setAvoid([])}>
                  Go through every name again
                </button>
              )}
            </fieldset>
          )}

          <div className="grid gap-3 md:grid-cols-2">
            <div className="border-l-4 border-[#1d70b8] bg-[#f3f2f1] p-3 text-sm">
              <p className="font-bold">Why this is worth knowing</p>
              <p>
                It shows how far the published records of {start.name} reach, and lets you open any name a few steps away and see the chain
                of records that links it back.
              </p>
            </div>
            <div className="border-l-4 border-[#b58800] bg-[#fff7e0] p-3 text-sm">
              <p className="font-bold">What this cannot tell you</p>
              <p>
                Being a few steps away is common and usually means nothing: a party or a large company links thousands of names. A chain
                shows that each pair is named in a published record, not that anyone at one end knows, deals with or influences anyone at the
                other. It does not suggest cause or wrongdoing.
              </p>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

function StepList({ start, step, inferred, avoid, noParties }: { start: ConnectionNode; step: number; inferred: boolean; avoid: string[]; noParties: boolean }) {
  const [filter, setFilter] = React.useState("");
  const [shown, setShown] = React.useState(50);
  const [term, setTerm] = React.useState("");
  React.useEffect(() => {
    const t = setTimeout(() => setTerm(filter), 250);
    return () => clearTimeout(t);
  }, [filter]);
  const q = useQuery({
    queryKey: ["degree-names", start.key, step, inferred, avoid.join(","), noParties, term, shown],
    queryFn: () =>
      getJson<StepNames>(`/api/connections/degrees?${qs(start.key, inferred, avoid, noParties, { step: String(step), q: term, limit: String(shown) })}`),
    staleTime: 5 * 60_000,
    placeholderData: (prev) => prev,
  });
  const id = `step-filter-${step}`;
  return (
    <div className="my-2 border border-[#b1b4b6] bg-white p-3">
      <label htmlFor={id} className="block text-sm font-bold">
        Filter step {step} by name
      </label>
      <input id={id} value={filter} onChange={(e) => setFilter(e.target.value)} className="mt-1 w-full max-w-md border-2 border-[#0b0c0c] px-2 py-1" />
      {q.data && (
        <p className="mt-2 text-xs text-[#505a5f]" aria-live="polite">
          {n0(q.data.total)} {q.data.total === 1 ? "name" : "names"}, A to Z. Each shows one chain back to {start.name}; there may be others.
        </p>
      )}
      <ul className="mt-2 space-y-3">
        {q.data?.names.map((r) => (
          <li key={r.node.key} className={"min-w-0 border-l-4 pl-3 " + (r.inferred ? "border-dashed border-[#6f4d00]" : "border-[#1d70b8]")}>
            <p className="flex flex-wrap items-baseline gap-x-2">
              <NodeName node={r.node} />
              {r.inferred && <span className="border border-dashed border-[#6f4d00] bg-[#fff7e0] px-1 text-xs font-bold text-[#6f4d00]">Chain includes a name-only match</span>}
            </p>
            <p className="text-sm text-[#3f474b] break-words">{r.chain.map((n) => n.name).join(" – ")}</p>
            <Link
              href={`/connections?mode=path&from=${encodeURIComponent(start.key)}&to=${encodeURIComponent(r.node.key)}&steps=${step}${inferred ? "&inferred=1" : ""}${noParties ? "" : "&parties=1"}`}
              className="link text-sm"
            >
              See the records for each step<span className="sr-only">, {start.name} to {r.node.name}</span>
            </Link>
          </li>
        ))}
      </ul>
      {q.data && q.data.total > q.data.names.length && (
        <button type="button" className="btn-bevel mt-3 !py-1 text-sm" onClick={() => setShown((n) => n + 100)}>
          Show 100 more ({n0(q.data.total - q.data.names.length)} not shown)
        </button>
      )}
    </div>
  );
}
