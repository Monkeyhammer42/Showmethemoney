import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { getRecordRoute } from "@/lib/routes";

type Row = { name: string; kind: string; count: number; first: string | null; last: string | null; recordIds: number[]; possibleOrgs?: { name: string; slug: string | null }[] };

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
      <h3 id="unlinked-names" className="text-lg font-bold">Also named in {name}'s records, not linked for certain</h3>
      <p className="mt-1 text-sm">
        Ministers' gifts, hospitality and meetings data gives these names only as written, with no ID, so they are not linked for certain. Where a name equals an organisation page's name, it is marked Suggested and also shown in the views above as a name match only. A–Z.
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
                  {(r.possibleOrgs?.length ?? 0) > 0 && (
                    <span className="block pl-4 text-[#505a5f]">
                      <span className="mr-1 inline-block border border-dashed border-[#6f4d00] bg-[#fff7e0] px-1 text-xs font-bold text-[#0b0c0c]">Suggested</span>
                      Possibly the same as{" "}
                      {r.possibleOrgs!.map((o, i) => (
                        <span key={o.slug ?? o.name}>
                          {i > 0 && ", "}
                          {o.slug ? <Link href={`/organisation/${o.slug}`} className="link">{o.name}</Link> : o.name}
                        </span>
                      ))}{" "}
                      (same name only)
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </details>
        );
      })}
    </section>
  );
}
