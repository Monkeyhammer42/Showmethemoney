import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { getRecordRoute } from "@/lib/routes";

type Row = { name: string; kind: string; count: number; first: string | null; last: string | null; recordIds: number[] };

const year = (a: string | null, b: string | null) => (!a ? "" : a.slice(0, 4) === b?.slice(0, 4) ? a.slice(0, 4) : `${a.slice(0, 4)} to ${b?.slice(0, 4)}`);

/** Names in a person's records that have no page on this site, so they cannot appear in the views above. */
export function UnlinkedNames({ nodeKey, name }: { nodeKey: string; name: string }) {
  const [type, id] = nodeKey.split(":");
  const q = useQuery({
    queryKey: ["connections-unlinked", nodeKey],
    enabled: type === "person",
    queryFn: async () => ((await (await fetch(`/api/connections-unlinked/${type}/${encodeURIComponent(id)}`)).json()).data ?? []) as Row[],
    staleTime: 5 * 60_000,
  });
  if (type !== "person" || !q.data?.length) return null;
  return (
    <section className="mt-6 border border-[#b1b4b6] bg-white p-4" aria-labelledby="unlinked-names">
      <h3 id="unlinked-names" className="text-lg font-bold">Also named in {name}'s records, with no page on this site</h3>
      <p className="mt-1 text-sm">
        Ministers' gifts, hospitality and meetings data gives these names only as written, so they are not linked to an organisation page and are not in the views above. A–Z.
      </p>
      {["Gift", "Hospitality", "Travel", "Meeting", "Other"].map((kind) => {
        const rows = q.data!.filter((r) => r.kind === kind);
        if (!rows.length) return null;
        const heading = { Gift: "Gifts", Hospitality: "Hospitality", Travel: "Travel", Meeting: "Meetings", Other: "Other records" }[kind];
        return (
          <details key={kind} className="mt-3" open={rows.length <= 15}>
            <summary className="cursor-pointer font-bold">
              {heading} ({rows.length} {rows.length === 1 ? "name" : "names"})
            </summary>
            <ul className="mt-2 space-y-1 text-sm">
              {rows.map((r) => (
                <li key={r.name}>
                  <strong>{r.name}</strong> – {r.count} {r.count === 1 ? "record" : "records"}
                  {r.first && `, ${year(r.first, r.last)}`}
                  {" · "}
                  <Link href={getRecordRoute(r.recordIds[0])} className="link">
                    {r.count === 1 ? "open the record" : "open the latest record"}
                  </Link>
                </li>
              ))}
            </ul>
          </details>
        );
      })}
    </section>
  );
}
