import * as React from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Loader2, X } from "lucide-react";
import { fetchCommon, fetchConnections, TYPE_LABEL, type ConnectionNode } from "@/lib/connections";
import { FlowSentence, InferredTag, NodeMeta, NodeName } from "./LinkFacts";
import { NodePicker } from "./NodePicker";

const MAX = 4;

/** Pick two to four names; list every name linked to all of them, with each one's own link, and any direct links between them. */
export function CommonMode({ keys, onKeys }: { keys: string[]; onKeys: (k: string[]) => void }) {
  const picked = useQueries({
    queries: keys.map((k) => ({
      queryKey: ["connections-node", k],
      queryFn: async () => (await fetchConnections(k, 0, 1)).node,
      staleTime: 10 * 60_000,
    })),
  });
  const nodes = picked.map((p) => p.data).filter((n): n is ConnectionNode => !!n);
  const ready = keys.length >= 2 && nodes.length === keys.length;

  const q = useQuery({
    queryKey: ["common", keys.join(",")],
    queryFn: () => fetchCommon(keys),
    enabled: ready,
    staleTime: 5 * 60_000,
  });

  return (
    <div className="space-y-6">
      <div className="max-w-xl space-y-3">
        <p className="text-sm text-[#3f474b]">
          Choose two to four people, organisations or APPGs. You will see every name that is linked to all of them, and which way each link goes.
        </p>
        {nodes.map((n, i) => (
          <div key={n.key} className="flex items-center gap-2 border border-[#b1b4b6] bg-white p-2">
            <span className="min-w-0 flex-1 break-words">
              <strong>
                {i + 1}. {n.name}
              </strong>
              <span className="block text-xs text-[#505a5f]">{TYPE_LABEL[n.type]}</span>
            </span>
            <button type="button" className="btn-bevel !py-1 text-sm" onClick={() => onKeys(keys.filter((k) => k !== n.key))}>
              <X className="h-4 w-4" aria-hidden="true" /> Remove<span className="sr-only"> {n.name}</span>
            </button>
          </div>
        ))}
        {keys.length < MAX && (
          <NodePicker
            key={keys.length}
            id={`common-${keys.length}`}
            label={keys.length < 2 ? `Name ${keys.length + 1}` : `Add another name (optional, up to ${MAX})`}
            value={null}
            onChange={(n) => n && !keys.includes(n.key) && onKeys([...keys, n.key])}
          />
        )}
      </div>

      {q.isLoading && ready && (
        <p className="flex items-center gap-2 text-sm text-[#505a5f]" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Working it out…
        </p>
      )}
      {q.isError && (
        <p className="text-sm text-[#942514]" role="alert">
          {q.error instanceof Error ? q.error.message : "Could not work this out."}
        </p>
      )}
      {q.data && (
        <section aria-labelledby="common-results" className="space-y-4">
          <h2 id="common-results" className="text-xl font-bold">
            {q.data.common.length === 0
              ? "No name is linked to all of them"
              : `${q.data.common.length} name${q.data.common.length === 1 ? " is" : "s are"} linked to all of them`}
          </h2>

          {q.data.between.length > 0 && (
            <div className="border-l-4 border-[#1d70b8] bg-white p-3">
              <h3 className="font-bold">Direct links between the names you chose</h3>
              <ul className="mt-2 space-y-2 text-sm">
                {q.data.between.map((b) => (
                  <li key={b.from.key + b.to.key}>
                    <ul className="space-y-1">
                      {(b.link.flows ?? []).map((f) => (
                        <FlowSentence key={f.direction + f.label} flow={f} from={b.from} to={b.to} />
                      ))}
                    </ul>
                    {b.link.inferred && <InferredTag />}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <ul className="space-y-3">
            {q.data.common.map((c) => (
              <li key={c.node.key} className={"border bg-white p-3 " + (c.links.some((l) => l.inferred) ? "border-dashed border-[#6f4d00]" : "border-[#b1b4b6]")}>
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <NodeName node={c.node} />
                  <NodeMeta node={c.node} />
                </p>
                <ul className="mt-2 space-y-2 text-sm">
                  {c.links.map((l, i) => (
                    <li key={q.data!.nodes[i].key}>
                      <ul className="space-y-1">
                        {(l.flows ?? []).map((f) => (
                          <FlowSentence key={f.direction + f.label} flow={f} from={q.data!.nodes[i]} to={c.node} />
                        ))}
                      </ul>
                      {l.inferred && (
                        <p className="mt-1">
                          <InferredTag />
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          <p className="text-xs text-[#505a5f]">
            Being linked to the same name only means that published records name both. It does not suggest any arrangement between them, or any wrongdoing.
          </p>
        </section>
      )}
    </div>
  );
}
