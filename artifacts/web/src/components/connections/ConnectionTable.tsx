import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Loader2 } from "lucide-react";
import {
  basisText,
  directionWord,
  downloadCsv,
  fetchConnections,
  formatAmount,
  linkGroup,
  TYPE_LABEL,
  type ConnectionLink,
  type ConnectionNode,
} from "@/lib/connections";
import { NodeName } from "./LinkFacts";

type SortKey = "name" | "type" | "way" | "kind" | "records" | "amount" | "first" | "last";

const GROUP_WORD = { in: "To", out: "From", both: "Both ways", none: "No direction" } as const;

function wayText(l: ConnectionLink, centre: string) {
  const g = linkGroup(l);
  if (g === "in") return `To ${centre}`;
  if (g === "out") return `From ${centre}`;
  return GROUP_WORD[g];
}

function amountOf(l: ConnectionLink) {
  return l.amount ?? null;
}

/**
 * Every link of one name as a table. Starts A to Z; any column can be sorted by
 * pressing its heading. Downloads as a CSV file.
 */
export function ConnectionTable({ start }: { start: ConnectionNode }) {
  const q = useQuery({
    queryKey: ["connections", start.key, 0, 500],
    queryFn: () => fetchConnections(start.key, 0, 500),
    staleTime: 5 * 60_000,
  });
  const [sort, setSort] = React.useState<{ key: SortKey; asc: boolean }>({ key: "name", asc: true });

  const rows = React.useMemo(() => {
    const list = [...(q.data?.links ?? [])];
    const val = (l: ConnectionLink): string | number => {
      switch (sort.key) {
        case "type":
          return TYPE_LABEL[l.node.type];
        case "way":
          return wayText(l, start.name);
        case "kind":
          return l.how.join(", ");
        case "records":
          return l.recordCount;
        case "amount":
          return amountOf(l) ?? -1;
        case "first":
          return l.firstDate ?? "";
        case "last":
          return l.lastDate ?? "";
        default:
          return l.node.name.toLowerCase();
      }
    };
    list.sort((a, b) => {
      const x = val(a);
      const y = val(b);
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return (sort.asc ? c : -c) || a.node.name.localeCompare(b.node.name);
    });
    return list;
  }, [q.data, sort, start.name]);

  if (q.isLoading)
    return (
      <p className="flex items-center gap-2 text-sm text-[#505a5f]" role="status">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
      </p>
    );
  if (q.isError || !q.data) return <p className="text-sm text-[#942514]" role="alert">Could not load the links.</p>;

  const head = (key: SortKey, text: string, numeric = false) => {
    const on = sort.key === key;
    return (
      <th scope="col" aria-sort={on ? (sort.asc ? "ascending" : "descending") : "none"} className={"border-b-2 border-[#0b0c0c] p-2 align-bottom " + (numeric ? "text-right" : "text-left")}>
        <button type="button" className="font-bold underline decoration-dotted underline-offset-2" onClick={() => setSort((s) => ({ key, asc: s.key === key ? !s.asc : true }))}>
          {text}
          <span aria-hidden="true">{on ? (sort.asc ? " ▲" : " ▼") : ""}</span>
        </button>
      </th>
    );
  };

  const csv = () =>
    downloadCsv(
      `links-of-${(start.slug ?? start.key).replace(/[^a-z0-9-]+/gi, "-")}.csv`,
      ["Name", "Type", "Which way", "What the records say", "Records", "Total amount stated (GBP)", "First date", "Last date", "How we know", "Sources", "Record ids"],
      rows.map((l) => [
        l.node.name,
        TYPE_LABEL[l.node.type],
        wayText(l, start.name),
        (l.flows ?? []).map((f) => (f.verb ? `${f.direction === "in" ? l.node.name : start.name} ${f.verb} ${f.direction === "in" ? start.name : l.node.name}` : f.label)).join("; ") || l.how.join("; "),
        l.recordCount,
        l.amount,
        l.firstDate,
        l.lastDate,
        basisText(l),
        l.sources.join("; "),
        l.recordIds.join(" "),
      ]),
    );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-[#3f474b]">
          {q.data.total} links{q.data.total > rows.length ? ` (showing the first ${rows.length})` : ""}. Choose how to sort them.
        </p>
        <button type="button" className="btn-bevel !py-1 text-sm" onClick={csv}>
          <Download className="h-4 w-4" aria-hidden="true" /> Download as CSV
        </button>
      </div>
      <div className="md:hidden space-y-2">
        <label htmlFor="table-sort" className="text-sm font-bold">
          Sort by
        </label>
        <select
          id="table-sort"
          className="block w-full border-2 border-[#0b0c0c] bg-white p-2 text-sm"
          value={`${sort.key}:${sort.asc ? "asc" : "desc"}`}
          onChange={(e) => {
            const [key, dir] = e.target.value.split(":");
            setSort({ key: key as SortKey, asc: dir === "asc" });
          }}
        >
          <option value="name:asc">Name, A to Z</option>
          <option value="name:desc">Name, Z to A</option>
          <option value="way:asc">Which way</option>
          <option value="kind:asc">What the records say</option>
          <option value="records:desc">Number of records, most first</option>
          <option value="amount:desc">Amount stated, largest first</option>
          <option value="last:desc">Most recent first</option>
          <option value="first:asc">Oldest first</option>
        </select>
        <ul className="space-y-2">
          {rows.map((l) => (
            <li key={l.node.key} className={"border bg-white p-3 text-sm " + (l.inferred ? "border-dashed border-[#6f4d00] bg-[#fff7e0]" : "border-[#b1b4b6]")}>
              <NodeName node={l.node} />
              <span className="ml-2 text-xs text-[#505a5f]">{TYPE_LABEL[l.node.type]}</span>
              <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
                <dt className="text-[#505a5f]">Which way</dt>
                <dd>{wayText(l, start.name)}</dd>
                <dt className="text-[#505a5f]">What</dt>
                <dd>{l.how.join(", ")}</dd>
                <dt className="text-[#505a5f]">Records</dt>
                <dd>{l.recordCount}</dd>
                <dt className="text-[#505a5f]">Amount</dt>
                <dd>{formatAmount(l.amount) ?? "None stated"}</dd>
                <dt className="text-[#505a5f]">Dates</dt>
                <dd>{l.firstDate && l.lastDate && l.firstDate !== l.lastDate ? `${l.firstDate} to ${l.lastDate}` : (l.lastDate ?? l.firstDate ?? "None given")}</dd>
              </dl>
              {l.inferred && <p className="mt-1 text-xs font-bold text-[#6f4d00]">Inferred: matched by name only</p>}
            </li>
          ))}
        </ul>
      </div>
      <div className="hidden md:block overflow-x-auto border border-[#b1b4b6] bg-white" tabIndex={0} role="region" aria-label={`Table of the links of ${start.name}. Scroll sideways on small screens.`}>
        <table className="w-full min-w-[46rem] border-collapse text-sm">
          <caption className="sr-only">Links of {start.name}</caption>
          <thead>
            <tr>
              {head("name", "Name")}
              {head("way", "Which way")}
              {head("kind", "What the records say")}
              {head("records", "Records", true)}
              {head("amount", "Amount stated", true)}
              {head("last", "Dates")}
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.node.key} className={"border-b border-[#b1b4b6] align-top " + (l.inferred ? "bg-[#fff7e0]" : "")}>
                <td className="p-2">
                  <NodeName node={l.node} />
                  <div className="text-xs text-[#505a5f]">{TYPE_LABEL[l.node.type]}</div>
                </td>
                <td className="p-2 whitespace-nowrap">{wayText(l, start.name)}</td>
                <td className="p-2">
                  {(l.flows ?? []).map((f) => (
                    <div key={f.direction + f.label}>
                      {f.label}
                      {linkGroup(l) === "both" && f.direction !== "none" ? <span className="text-[#505a5f]"> ({directionWord(f.direction, start.name).toLowerCase()})</span> : null}
                    </div>
                  ))}
                  {l.inferred && <div className="text-xs font-bold text-[#6f4d00]">Inferred: matched by name only</div>}
                </td>
                <td className="p-2 text-right tabular-nums">{l.recordCount}</td>
                <td className="p-2 text-right tabular-nums">{formatAmount(l.amount) ?? "—"}</td>
                <td className="p-2 whitespace-nowrap text-xs">
                  {l.firstDate && l.lastDate && l.firstDate !== l.lastDate ? `${l.firstDate} to ${l.lastDate}` : (l.lastDate ?? l.firstDate ?? "—")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-[#505a5f]">Rows with a yellow background are inferred links (matched by name only). Sorting is your choice; the site does not rank anyone.</p>
    </div>
  );
}
