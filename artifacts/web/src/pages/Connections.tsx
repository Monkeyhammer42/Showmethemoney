import * as React from "react";
import { UnlinkedNames } from "@/components/connections/UnlinkedNames";
import { Link, useSearch, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownUp, Loader2 } from "lucide-react";
import { Container, PageIntro, Window } from "@/components/shared";
import { NodePicker } from "@/components/connections/NodePicker";
import { ConnectionTree } from "@/components/connections/ConnectionTree";
import { FlowPicture } from "@/components/connections/FlowPicture";
import { LinkMap } from "@/components/connections/LinkMap";
import { MoneyFlow } from "@/components/connections/MoneyFlow";
import { ConnectionTable } from "@/components/connections/ConnectionTable";
import { ConnectionTimeline } from "@/components/connections/ConnectionTimeline";
import { CommonMode } from "@/components/connections/CommonLinks";
import { StepsAway } from "@/components/connections/StepsAway";
import { LinkFacts, NodeMeta, NodeName } from "@/components/connections/LinkFacts";
import { fetchChains, fetchConnections, type ConnectionNode } from "@/lib/connections";

const DISCLAIMER =
  "A chain only shows that these published records exist and name both sides of each step. It does not suggest that one thing caused another, or any wrongdoing.";

/** Turn a "person:12" or "person:slug" reference from the URL into a node. */
function useNodeFromKey(key: string | null) {
  return useQuery({
    queryKey: ["connections-node", key],
    queryFn: async () => (await fetchConnections(key!, 0, 1)).node,
    enabled: !!key,
    staleTime: 10 * 60_000,
  });
}

export default function Connections() {
  const search = useSearch();
  const [, navigate] = useLocation();
  const params = React.useMemo(() => new URLSearchParams(search), [search]);
  const mode: "explore" | "path" | "common" =
    params.get("mode") === "common" ? "common" : params.get("mode") === "path" || params.get("to") ? "path" : "explore";

  const setParams = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(search);
    for (const [k, v] of Object.entries(next)) {
      if (v == null || v === "") p.delete(k);
      else p.set(k, v);
    }
    navigate(`/connections${p.toString() ? `?${p}` : ""}`, { replace: true });
  };

  const tabCls = "btn-bevel !py-2 text-sm";
  return (
    <Container className="py-10">
      <PageIntro
        title="Connections"
        description="Follow published records from one name to the next, ask how two names are connected, or see what several names have in common. Every step links to the records behind it."
      />
      <nav aria-label="Ways to explore" className="mb-6 flex flex-wrap gap-2">
        <Link href={`/connections${params.get("start") ? `?start=${encodeURIComponent(params.get("start")!)}` : ""}`} className={tabCls} aria-current={mode === "explore" ? "page" : undefined}>
          Explore from one name
        </Link>
        <Link
          href={`/connections?mode=path${params.get("from") ? `&from=${encodeURIComponent(params.get("from")!)}` : ""}`}
          className={tabCls}
          aria-current={mode === "path" ? "page" : undefined}
        >
          How are two names connected?
        </Link>
        <Link href="/connections?mode=common" className={tabCls} aria-current={mode === "common" ? "page" : undefined}>
          What do names have in common?
        </Link>
      </nav>
      {mode === "explore" ? (
        <ExploreMode
          startKey={params.get("start") ?? params.get("explore") ?? params.get("entity")}
          onStart={(k) => setParams({ start: k, explore: null, entity: null, label: null, slug: null })}
          view={(params.get("view") as ViewId) ?? "web"}
          onView={(v) => setParams({ view: v === "web" ? null : v })}
        />
      ) : mode === "common" ? (
        <CommonMode keys={(params.get("names") ?? "").split(",").filter(Boolean)} onKeys={(k) => setParams({ names: k.join(",") || null })} />
      ) : (
        <PathMode
          fromKey={params.get("from")}
          toKey={params.get("to")}
          maxSteps={Math.min(7, Math.max(1, Number(params.get("steps") ?? 4) || 4))}
          includeInferred={params.get("inferred") === "1"}
          includeMeetings={params.get("meetings") === "1"}
          noParties={params.get("parties") !== "1"}
          setParams={setParams}
        />
      )}
    </Container>
  );
}

const VIEWS = [
  { id: "web", label: "Web (layers)", help: "Choose any name to add its own links as the next ring out, up to 7 steps. Curved lines show links between names on different branches. Press Cone view to tip it into layers, or Groups to split it into a cone per group." },
  { id: "picture", label: "Picture", help: "Arrows show which way money, gifts, support, shares or roles went. Choose a name to see the records, then put it in the middle to keep going." },
  { id: "money", label: "Money flow", help: "Stated amounts going to and from this name, drawn as bands. Choose a name to move to it." },
  { id: "table", label: "Table", help: "Every link in rows. Sort by any column and download as a CSV file." },
  { id: "timeline", label: "Timeline", help: "Every record in date order. Narrow it to the records shared with one other name." },
  { id: "steps", label: "Steps away (up to 7)", help: "How many names are reached at each step, from 1 to 7. Open a step to see its names and the chain back." },
  { id: "list", label: "List", help: "Open any name to see what it is linked to. Keep going as far as you like." },
] as const;
type ViewId = (typeof VIEWS)[number]["id"];

function ExploreMode({
  startKey,
  onStart,
  view,
  onView,
}: {
  startKey: string | null;
  onStart: (k: string | null) => void;
  view: ViewId;
  onView: (v: ViewId) => void;
}) {
  const start = useNodeFromKey(startKey);
  const current = VIEWS.find((v) => v.id === view) ?? VIEWS[0];

  return (
    <div className="space-y-6">
      <div className="max-w-xl">
        <NodePicker id="explore-start" label="Start from" value={start.data ?? null} onChange={(n) => onStart(n?.key ?? null)} />
        {start.isLoading && <p className="mt-2 text-sm text-[#505a5f]">Loading…</p>}
        {start.isError && (
          <p className="mt-2 text-sm text-[#942514]" role="alert">
            That name could not be found.
          </p>
        )}
        {!startKey && (
          <p className="mt-2 text-sm text-[#3f474b]">
            Type a person, organisation or APPG, then choose how to see its links: a picture, a money flow chart, a table, a timeline or a list.
          </p>
        )}
      </div>
      {!startKey && <Examples onStart={onStart} />}
      {start.data && (
        <Window title={`Linked to ${start.data.name}`} bodyClassName="p-4">
          <div className="mb-3 flex flex-wrap items-center gap-3" role="group" aria-label="How to show the links">
            <button type="button" className="btn-bevel !py-1 text-sm" aria-pressed={current.id === "web"} onClick={() => onView("web")}>
              Web (layers)
            </button>
            <label className="flex items-center gap-2 text-sm">
              <span>More views</span>
              <select
                className="border border-[#0b0c0c] bg-white px-2 py-1 text-sm"
                value={current.id === "web" ? "" : current.id}
                onChange={(e) => onView((e.target.value || "web") as ViewId)}
              >
                <option value="">Choose a view…</option>
                {VIEWS.filter((v) => v.id !== "web").map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="mb-4 text-sm text-[#3f474b]">
            {current.help}{" "}
            <Link href={`/connections?mode=path&from=${encodeURIComponent(start.data.key)}`} className="link">
              How is {start.data.name} connected to someone else?
            </Link>
          </p>
          {current.id === "picture" && <FlowPicture start={start.data} />}
          {current.id === "web" && <LinkMap rootKey={start.data.key} name={start.data.name} />}
          {current.id === "money" && <MoneyFlow start={start.data} onFollow={(n) => onStart(n.key)} />}
          {current.id === "table" && <ConnectionTable start={start.data} />}
          {current.id === "timeline" && <ConnectionTimeline start={start.data} />}
          {current.id === "steps" && <StepsAway start={start.data} />}
          {current.id === "list" && <ConnectionTree rootKey={start.data.key} rootName={start.data.name} />}
          <UnlinkedNames nodeKey={start.data.key} name={start.data.name} />
        </Window>
      )}
    </div>
  );
}

function PathMode({
  fromKey,
  toKey,
  maxSteps,
  includeInferred,
  includeMeetings,
  noParties,
  setParams,
}: {
  fromKey: string | null;
  toKey: string | null;
  maxSteps: number;
  includeInferred: boolean;
  includeMeetings: boolean;
  noParties: boolean;
  setParams: (p: Record<string, string | null>) => void;
}) {
  const from = useNodeFromKey(fromKey);
  const to = useNodeFromKey(toKey);
  const ready = !!(from.data && to.data);
  const chains = useQuery({
    queryKey: ["connections-chains", from.data?.key, to.data?.key, maxSteps, includeInferred, includeMeetings, noParties],
    queryFn: () => fetchChains(from.data!.key, to.data!.key, maxSteps, includeInferred, includeMeetings, noParties),
    enabled: ready && from.data!.key !== to.data!.key,
    staleTime: 5 * 60_000,
  });

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-[1fr_auto_1fr] md:items-end">
        <NodePicker id="path-from" label="From" value={from.data ?? null} onChange={(n) => setParams({ from: n?.key ?? null, mode: "path" })} />
        <button
          type="button"
          className="btn-bevel !py-2 text-sm justify-self-start"
          onClick={() => setParams({ from: toKey, to: fromKey, mode: "path" })}
          disabled={!fromKey && !toKey}
        >
          <ArrowDownUp className="h-4 w-4" aria-hidden="true" /> Swap
        </button>
        <NodePicker id="path-to" label="To" value={to.data ?? null} onChange={(n) => setParams({ to: n?.key ?? null, mode: "path" })} />
      </div>
      <fieldset className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <legend className="sr-only">Options</legend>
        <label className="flex items-center gap-2 text-sm">
          Up to
          <select
            value={maxSteps}
            onChange={(e) => setParams({ steps: e.target.value })}
            className="border-2 border-[#0b0c0c] bg-white px-2 py-1"
          >
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <option key={n} value={n}>
                {n} step{n === 1 ? "" : "s"}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={noParties}
            onChange={(e) => setParams({ parties: e.target.checked ? null : "1" })}
          />
          Don’t go through political parties
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={includeInferred}
            onChange={(e) => setParams({ inferred: e.target.checked ? "1" : null })}
          />
          Include inferred links (matched by name only)
        </label>
        {includeInferred && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={includeMeetings}
              onChange={(e) => setParams({ meetings: e.target.checked ? "1" : null })}
            />
            Also include meetings matched by name only (often unrelated)
          </label>
        )}
      </fieldset>

      <p className="text-sm text-[#3f474b] max-w-3xl">{DISCLAIMER}</p>

      {ready && from.data!.key === to.data!.key && <p className="text-sm">Choose two different names.</p>}
      {chains.isLoading && (
        <p className="flex items-center gap-2 text-sm text-[#505a5f]" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Looking for chains…
        </p>
      )}
      {chains.isError && (
        <p className="text-sm text-[#942514]" role="alert">
          {chains.error instanceof Error ? chains.error.message : "Could not work out the chains."}
        </p>
      )}
      {chains.data && (
        <section aria-live="polite" aria-labelledby="chains-heading">
          <h2 id="chains-heading" className="text-2xl font-serif font-bold">
            {chains.data.chains.length === 0
              ? `No chain of up to ${maxSteps} step${maxSteps === 1 ? "" : "s"} found`
              : `${chains.data.chains.length}${chains.data.truncated ? "+" : ""} chain${chains.data.chains.length === 1 ? "" : "s"} found, shortest first`}
          </h2>
          {chains.data.chains.length === 0 && (
            <p className="mt-2 text-sm text-[#3f474b]">
              Try more steps{includeInferred ? "" : ", or include inferred links"}. No chain does not mean there is no relationship, only that the published records here do not show one.
            </p>
          )}
          {chains.data.truncated && <p className="mt-2 text-sm text-[#3f474b]">Only the first chains are shown. Fewer steps gives a shorter list.</p>}
          {chains.data.chains.some((c) => c.inferred) && (
            <p className="mt-2 text-sm text-[#3f474b]">
              Chains with only official links come first. Chains with a dashed border include a link matched by name only, which may not be the same person or body.
            </p>
          )}
          {chains.data.leftOutMeetingMatches && (
            <p className="mt-2 text-sm text-[#3f474b]">
              Some chains through ministerial meetings matched by name only are left out, because they are usually unrelated. Tick “Also include meetings matched by name only” to see them.
            </p>
          )}
          <ol className="mt-4 space-y-6">
            {chains.data.chains.map((c, i) => (
              <li key={i} className={"border bg-white p-4 " + (c.inferred ? "border-dashed border-[#6f4d00]" : "border-[#b1b4b6]")}>
                <h3 className="text-base font-bold">
                  Chain {i + 1}: {c.steps.length} step{c.steps.length === 1 ? "" : "s"}
                  {c.inferred ? " (includes an inferred link)" : ""}
                </h3>
                <p className="mt-1 text-sm text-[#3f474b] break-words">{c.nodes.map((n) => n.name).join(" – ")}</p>
                <ol className="mt-3 space-y-3">
                  {c.nodes.map((n, j) => (
                    <li key={n.key + j} className="min-w-0">
                      <p className="flex flex-wrap items-baseline gap-x-2">
                        <NodeName node={n} />
                        <NodeMeta node={n} />
                      </p>
                      {j < c.steps.length && (
                        <div className="ml-2 mt-2 border-l-4 border-[#1d70b8] pl-3">
                          <p className="text-xs font-bold uppercase tracking-wide text-[#505a5f]">Step {j + 1}: linked to {c.nodes[j + 1].name}</p>
                          <LinkFacts step={c.steps[j]} compact from={n} to={c.nodes[j + 1]} />
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

type Ex = { key: string; name: string; type: "person" | "organisation"; why: string };

/** Starting points: the first name A to Z from some of the cross-checks, so there is something to see before typing. */
function Examples({ onStart }: { onStart: (k: string) => void }) {
  const q = useQuery({
    queryKey: ["connection-examples"],
    queryFn: async () => {
      const r = await fetch("/api/connection-examples");
      if (!r.ok) throw new Error("Could not load");
      return (await r.json()).data as { examples: Ex[]; pair: { from: Ex; to: Ex } | null };
    },
    staleTime: 30 * 60_000,
  });
  if (!q.data || (!q.data.examples.length && !q.data.pair)) return null;
  const { examples, pair } = q.data;
  return (
    <section aria-labelledby="examples" className="border border-[#b1b4b6] bg-white p-4">
      <h2 id="examples" className="text-lg font-bold">
        Not sure where to start? Try one of these
      </h2>
      <p className="mt-1 text-sm text-[#3f474b]">Names that appear in a cross-check, the first A to Z from each. They are examples, not a selection by size or importance.</p>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2">
        {examples.map((e) => (
          <li key={e.key} className="border border-[#b1b4b6] p-3">
            <button type="button" className="link text-left font-bold" onClick={() => onStart(e.key)}>
              See the links of {e.name}
            </button>
            <p className="text-sm text-[#3f474b]">
              {e.type === "person" ? "Person" : "Organisation"}. {e.why}.
            </p>
          </li>
        ))}
      </ul>
      {pair && (
        <p className="mt-3 text-sm">
          Or ask how two names are connected:{" "}
          <Link href={`/connections?mode=path&from=${encodeURIComponent(pair.from.key)}&to=${encodeURIComponent(pair.to.key)}`} className="link font-bold">
            How is {pair.from.name} connected to {pair.to.name}?
          </Link>
        </p>
      )}
    </section>
  );
}
