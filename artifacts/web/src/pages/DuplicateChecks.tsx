import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Container, PageIntro } from "@/components/shared";

type Item = {
  id: number;
  entityType: "person" | "organisation";
  decision: "same" | "different" | "unsure" | "grouped";
  strength: "verified" | "inferred" | null;
  reasons: string[];
  checkedAt: string;
  a: { id: number; name: string; slug: string | null };
  b: { id: number; name: string; slug: string | null };
};
type Resp = { counts: { entity_type: string; decision: string; n: number }[]; total: number; items: Item[] };

const DECISIONS: { id: "" | Item["decision"]; label: string }[] = [
  { id: "", label: "All" },
  { id: "same", label: "Combined" },
  { id: "unsure", label: "Kept apart, for review: records do not settle it" },
  { id: "grouped", label: "Linked, not combined (individual donors)" },
  { id: "different", label: "Kept apart: records show two" },
];

function decisionText(i: Item) {
  if (i.decision === "same") return i.strength === "verified" ? "Combined (verified)" : "Combined (inferred)";
  if (i.decision === "grouped") return "Linked as possibly the same (inferred)";
  if (i.decision === "different") return i.strength === "verified" ? "Kept apart: two in official records (verified)" : "Kept apart: records point to two (inferred)";
  return "Kept apart: not settled";
}

function PageLink({ type, p }: { type: Item["entityType"]; p: Item["a"] }) {
  if (!p.slug) return <span className="font-bold">{p.name}</span>;
  return (
    <Link href={`/${type === "person" ? "person" : "organisation"}/${p.slug}`} className="link font-bold">
      {p.name}
    </Link>
  );
}

export default function DuplicateChecks() {
  const [decision, setDecision] = React.useState<"" | Item["decision"]>("same");
  const [type, setType] = React.useState<"" | Item["entityType"]>("");
  const [q, setQ] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [limit, setLimit] = React.useState(50);
  React.useEffect(() => setLimit(50), [decision, type, query]);
  const res = useQuery({
    queryKey: ["duplicate-checks", decision, type, query, limit],
    queryFn: async () => {
      const u = new URLSearchParams({ limit: String(limit) });
      if (decision) u.set("decision", decision);
      if (type) u.set("type", type);
      if (query) u.set("q", query);
      const r = await fetch(`/api/duplicate-checks?${u}`);
      if (!r.ok) throw new Error("Could not load");
      return (await r.json()) as Resp;
    },
    placeholderData: (prev) => prev,
  });
  const count = (t: string, d: string) => res.data?.counts.find((c) => c.entity_type === t && c.decision === d)?.n ?? 0;

  return (
    <Container className="py-10 max-w-5xl">
      <PageIntro
        title="Duplicate checks"
        description="Pages that may be the same person or body, what official records say about each pair, and what was done."
      />

      {res.data && (
        <div className="win mb-6 overflow-x-auto p-4" tabIndex={0} role="region" aria-label="Pairs checked">
          <table className="w-full text-left text-sm">
            <caption className="mb-2 text-left font-bold">Pairs checked</caption>
            <thead>
              <tr>
                <th scope="col" className="pr-4">
                  Kind
                </th>
                <th scope="col" className="pr-4">
                  Combined
                </th>
                <th scope="col" className="pr-4">
                  Kept apart: records do not settle it
                </th>
                <th scope="col" className="pr-4">
                  Kept apart: records show two
                </th>
                <th scope="col">Linked, not combined (individual donors)</th>
              </tr>
            </thead>
            <tbody>
              {(["person", "organisation"] as const).map((t) => (
                <tr key={t} className="border-t border-[#b1b4b6]">
                  <th scope="row" className="py-1 pr-4">
                    {t === "person" ? "People" : "Organisations"}
                  </th>
                  <td className="pr-4">{count(t, "same")}</td>
                  <td className="pr-4">{count(t, "unsure")}</td>
                  <td className="pr-4">{count(t, "different")}</td>
                  <td>{count(t, "grouped")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <form
        className="mb-4 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(q.trim());
        }}
      >
        <label className="text-sm font-bold">
          What was done
          <select className="mt-1 block border-2 border-[#0b0c0c] bg-white px-2 py-1 font-normal" value={decision} onChange={(e) => setDecision(e.target.value as typeof decision)}>
            {DECISIONS.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-bold">
          Kind
          <select className="mt-1 block border-2 border-[#0b0c0c] bg-white px-2 py-1 font-normal" value={type} onChange={(e) => setType(e.target.value as typeof type)}>
            <option value="">People and organisations</option>
            <option value="person">People</option>
            <option value="organisation">Organisations</option>
          </select>
        </label>
        <label className="text-sm font-bold">
          Name
          <input className="mt-1 block border-2 border-[#0b0c0c] px-2 py-1 font-normal" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <button type="submit" className="btn-bevel">
          Search
        </button>
      </form>

      {res.isLoading && <p role="status">Loading…</p>}
      {res.isError && <p role="alert">The checks could not be loaded. Try again later.</p>}
      {res.data && (
        <>
          <p className="mb-3 text-sm" role="status">
            {res.data.total} {res.data.total === 1 ? "pair" : "pairs"}
          </p>
          <ul className="space-y-3">
            {res.data.items.map((i) => (
              <li key={i.id} className={"win p-3 text-sm border-l-4 " + (i.decision === "same" ? (i.strength === "verified" ? "border-[#00703c]" : "border-dashed border-[#6f4d00]") : "border-[#505a5f]")}>
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <PageLink type={i.entityType} p={i.a} />
                  <span aria-hidden="true">/</span>
                  <span className="sr-only">and</span>
                  <PageLink type={i.entityType} p={i.b} />
                  <span className={"px-1 text-xs font-bold " + (i.decision === "same" ? (i.strength === "verified" ? "border border-[#00703c] bg-[#e6f4ec] text-[#00703c]" : "border border-dashed border-[#6f4d00] bg-[#fff7e0] text-[#6f4d00]") : "border border-[#505a5f] bg-[#f3f2f1] text-[#0b0c0c]")}>
                    {decisionText(i)}
                  </span>
                </p>
                <ul className="mt-1 list-disc pl-5">
                  {i.reasons.map((r, k) => (
                    <li key={k}>{r}</li>
                  ))}
                </ul>
                <p className="mt-1 text-xs text-[#3f474b]">
                  {i.entityType === "person" ? "People" : "Organisations"} · checked {new Date(i.checkedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                </p>
              </li>
            ))}
          </ul>
          {res.data.items.length < res.data.total && (
            <button type="button" className="btn-bevel mt-4" onClick={() => setLimit((l) => Math.min(200, l + 50))} disabled={limit >= 200}>
              {limit >= 200 ? "Narrow the search to see more" : "Show 50 more"}
            </button>
          )}
        </>
      )}

      <div className="mt-8 grid gap-3 md:grid-cols-2">
        <div className="border-l-4 border-[#1d70b8] bg-[#f3f2f1] p-3 text-sm">
          <p className="font-bold">Why this is worth knowing</p>
          <p>
            Each register lists people and bodies its own way, so one politician or company can appear as several pages. Links only join up when those pages are
            combined. Each week a check looks every likely pair up in official records (UK Parliament, the Scottish Parliament, the Northern Ireland Assembly, the
            Electoral Commission and Companies House) and combines only the pairs those records agree on. Nothing is deleted, and any combine can be undone.
          </p>
        </div>
        <div className="border-l-4 border-[#b58800] bg-[#fff7e0] p-3 text-sm">
          <p className="font-bold">What this cannot tell you</p>
          <p>
            Only a shared official number proves two pages are the same. “Combined (inferred)” means the records agree on name, office, party and dates, but no single
            number joins them. Pairs the records do not settle are kept apart, so some duplicates remain. Individual donors with exactly the same cleaned name and donor type are combined (inferred); near matches are listed here for review and never combined automatically. Pairs are found from
            similar names, so two pages written very differently are not checked.
          </p>
        </div>
      </div>
    </Container>
  );
}
