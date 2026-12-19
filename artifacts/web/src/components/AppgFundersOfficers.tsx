import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Window } from "@/components/shared";
import { fetchConnections, formatAmount, formatDates, type ConnectionLink } from "@/lib/connections";
import { InferredTag, NodeMeta, NodeName } from "@/components/connections/LinkFacts";

/**
 * Who supports this APPG and who is listed as running it, from the APPG register.
 * Everything else linked to the group stays in the Connections section.
 */
export function AppgFundersOfficers({ appgId, name }: { appgId: number; name: string }) {
  const key = `appg:${appgId}`;
  const q = useQuery({
    queryKey: ["connections", key, 0, 500],
    queryFn: () => fetchConnections(key, 0, 500),
    staleTime: 5 * 60_000,
  });
  const links = q.data?.links ?? [];
  const supporters = links.filter((l) => (l.flows ?? []).some((f) => f.direction === "in" && f.verb === "gave support to"));
  const officers = links.filter((l) => (l.flows ?? []).some((f) => f.verb === "is listed as an officer of"));

  const row = (l: ConnectionLink, verb: string) => {
    const f = (l.flows ?? []).filter((x) => x.verb === verb);
    const amount = f.reduce<number | null>((s, x) => (x.amount == null ? s : (s ?? 0) + x.amount), null);
    return (
      <li key={l.node.key} className={"border bg-white p-2 text-sm " + (l.inferred ? "border-dashed border-[#6f4d00]" : "border-[#b1b4b6]")}>
        <p className="flex flex-wrap items-baseline gap-x-2">
          <NodeName node={l.node} />
          <NodeMeta node={l.node} />
        </p>
        <p className="text-[#3f474b]">
          {[f.reduce((s, x) => s + x.count, 0) === 1 ? "1 entry" : `${f.reduce((s, x) => s + x.count, 0)} entries`, amount ? `${formatAmount(amount)} stated` : null, formatDates(l.firstDate, l.lastDate)]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {l.inferred && <InferredTag />}
      </li>
    );
  };

  return (
    <Window title="Who supports it and who runs it" bodyClassName="p-4" id="appg-funders">
      <p className="mb-4 text-sm text-[#3f474b]">
        From the Register of All-Party Parliamentary Groups. Supporters are organisations the register lists as giving money, staff or other help to {name}.
        Officers are the members the register lists as running it. Listed A to Z.
      </p>
      {q.isLoading && (
        <p className="flex items-center gap-2 text-sm text-[#505a5f]" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
        </p>
      )}
      {q.isError && (
        <p className="text-sm text-[#942514]" role="alert">
          Could not load this.
        </p>
      )}
      {q.data && (
        <div className="grid gap-6 md:grid-cols-2">
          <section aria-labelledby="appg-supporters">
            <h3 id="appg-supporters" className="text-base font-bold">
              Supporters ({supporters.length})
            </h3>
            {supporters.length ? <ul className="mt-2 space-y-2">{supporters.map((l) => row(l, "gave support to"))}</ul> : <p className="mt-1 text-sm text-[#505a5f]">None listed in the records we hold.</p>}
          </section>
          <section aria-labelledby="appg-officers">
            <h3 id="appg-officers" className="text-base font-bold">
              Officers ({officers.length})
            </h3>
            {officers.length ? <ul className="mt-2 space-y-2">{officers.map((l) => row(l, "is listed as an officer of"))}</ul> : <p className="mt-1 text-sm text-[#505a5f]">None listed in the records we hold.</p>}
          </section>
        </div>
      )}
    </Window>
  );
}
