import * as React from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Container } from "@/components/shared";
import { YearBars, type YearSeries } from "@/components/YearBars";
import { SWIM_KINDS } from "@/components/SwimlaneTimeline";
import { getEntityRoute } from "@/lib/routes";

type Group = {
  key: string;
  kind: string;
  role: "from" | "to" | "person";
  label: string;
  records: number;
  amount: number;
  noAmount: number;
  inferred: number;
  others: number;
  list: { type: "person" | "organisation" | "appg" | null; name: string; slug: string | null; records: number; amount: number; first: string | null; last: string | null; inferred: boolean }[];
};
type Glance = {
  name: string;
  years: { year: number; group: string; amount: number; records: number }[];
  groups: Group[];
  linked: { people: number; organisations: number; appgs: number };
  undated: number;
};

const COLOR = { ...Object.fromEntries(SWIM_KINDS.map((k) => [k.kind, k.color])), public: "#8a6d00", advice: "#0b0c0c" } as Record<string, string>;
const MONEY_KINDS = ["money", "public", "contract", "gift", "work"];
const SHOW_FIRST = 12;
const money = (v: number) => `£${Math.round(v).toLocaleString("en-GB")}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
const yr = (d: string | null) => d?.slice(0, 4) ?? "";
function span(a: string | null, b: string | null) {
  const x = yr(a);
  const y = yr(b);
  return !x ? "no date given" : x === y || !y ? x : `${x} to ${y}`;
}

/**
 * "Money at a glance": amounts stated in the records of one person or organisation, per year,
 * and who was on the other side, A to Z. Shown near the top of profiles.
 */
export function MoneyGlance({ type, slug }: { type: "person" | "organisation"; slug: string }) {
  const q = useQuery({
    queryKey: ["glance", type, slug],
    queryFn: async () => {
      const r = await fetch(`/api/glance/${type}/${encodeURIComponent(slug)}`);
      if (!r.ok) throw new Error("Could not load");
      return (await r.json()).data as Glance;
    },
    staleTime: 5 * 60_000,
  });
  const g = q.data;
  if (!g) return null;
  const withMoney = g.groups.filter((x) => MONEY_KINDS.includes(x.kind) && x.amount > 0);
  const total = g.groups.reduce((n, x) => n + x.records, 0);
  if (total === 0) return null;

  // One colour per kind of record. If an organisation both gave and received the same kind, the received part is hatched.
  const series: YearSeries[] = withMoney.map((x) => ({
    id: x.key,
    label: x.label,
    color: COLOR[x.kind] ?? "#505a5f",
    hatch: x.role === "to" && withMoney.some((o) => o.kind === x.kind && o.role === "from"),
  }));
  const dated = g.years.map((y) => y.year);
  const linkedParts = [
    g.linked.organisations ? plural(g.linked.organisations, "organisation") : null,
    g.linked.people ? plural(g.linked.people, "person", "people") : null,
    g.linked.appgs ? plural(g.linked.appgs, "all-party group") : null,
  ].filter(Boolean) as string[];
  const headingId = `glance-${slug}`;

  return (
    <Container className="mb-6">
      <section aria-labelledby={headingId} className="border-2 border-[#0b0c0c] bg-white p-4 sm:p-5">
        <h2 id={headingId} className="text-xl font-bold">
          Money and links at a glance
        </h2>
        <p className="mt-1 text-sm text-[#3f474b]">
          {plural(total, "record")}
          {dated.length ? `, ${Math.min(...dated)} to ${Math.max(...dated)}` : ""}
          {linkedParts.length ? `, naming ${linkedParts.join(", ")}` : ""}.{" "}
          <Link href={`/trail/${type}/${slug}`} className="link">
            See every record on the money trail
          </Link>{" "}
          ·{" "}
          <a href="#profile-connections" className="link">
            See the links as a picture
          </a>
        </p>

        {withMoney.length > 0 && (
          <div className="mt-4">
            <YearBars
              series={series}
              points={g.years.map((y) => ({ year: y.year, series: y.group, amount: y.amount, records: y.records }))}
              caption={`Amounts stated per year in the records of ${g.name}`}
            />
          </div>
        )}

        <div className="mt-4 space-y-2">
          {g.groups.map((grp, i) => (
            <GroupBlock key={grp.key} grp={grp} open={i === 0 && grp.list.length > 0} />
          ))}
        </div>

        <div className="mt-4 grid gap-3 text-sm md:grid-cols-2">
          <div className="border-l-4 border-[#1d70b8] bg-[#f3f2f1] p-3">
            <p className="font-bold">Why this is worth knowing</p>
            <p>It shows in one place how much money the official registers record, when, and who was on the other side, so you can see where to look closer.</p>
          </div>
          <div className="border-l-4 border-[#b58800] bg-[#fff7d6] p-3">
            <p className="font-bold">What this cannot tell you</p>
            <p>
              Totals add up amounts as each record states them; the same money can appear in more than one register, and some records give no amount
              {g.undated ? ` (${plural(g.undated, "record")} here give no date and are not in the chart)` : ""}. Lists are A to Z, not by size. A record shows that something was published, not why.
            </p>
          </div>
        </div>
      </section>
    </Container>
  );
}

function GroupBlock({ grp, open }: { grp: Group; open: boolean }) {
  const [all, setAll] = React.useState(false);
  const [f, setF] = React.useState("");
  const list = f ? grp.list.filter((x) => x.name.toLowerCase().includes(f.toLowerCase())) : grp.list;
  const shown = all || f ? list : list.slice(0, SHOW_FIRST);
  const maxAmt = Math.max(...grp.list.map((x) => x.amount), 1);
  const color = COLOR[grp.kind] ?? "#505a5f";
  const hasMoney = grp.amount > 0;
  return (
    <details className="border border-[#b1b4b6]" open={open}>
      <summary className="cursor-pointer p-3">
        <span className="font-bold">{grp.label}</span>
        <span className="text-[#3f474b]">
          {" "}
          – {plural(grp.records, "record")}
          {hasMoney ? `, ${money(grp.amount)} stated` : ""}
          {grp.others ? `, ${plural(grp.others, "name")}` : ""}
          {grp.inferred ? `, ${grp.inferred} matched by name only` : ""}
        </span>
      </summary>
      <div className="border-t border-[#b1b4b6] p-3">
        {grp.list.length === 0 ? (
          <p className="text-sm">These records do not name another person or organisation with a page on this site.</p>
        ) : (
          <>
            {grp.list.length > SHOW_FIRST && (
              <label className="mb-2 block text-sm font-bold">
                Filter by name
                <input value={f} onChange={(e) => setF(e.target.value)} className="mt-1 block w-full max-w-xs border-2 border-[#0b0c0c] px-2 py-1 font-normal" />
              </label>
            )}
            <ul className="space-y-2">
              {shown.map((x) => {
                const href = x.type && x.slug ? getEntityRoute(x.type, x.slug) : null;
                return (
                  <li key={`${x.type}:${x.slug}:${x.name}`} className="grid gap-x-3 text-sm sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
                    <span className="min-w-0 break-words">
                      {href ? (
                        <Link href={href} className="link">
                          {x.name}
                        </Link>
                      ) : (
                        x.name
                      )}
                      {x.inferred && (
                        <span className="ml-1.5 inline-block border border-dashed border-[#6f4d00] bg-[#fff7e0] px-1 text-xs font-bold text-[#6f4d00]">Matched by name only</span>
                      )}
                    </span>
                    <span className="flex min-w-0 items-center gap-2">
                      {hasMoney && (
                        <span className="h-3 flex-1 bg-[#f3f2f1]" aria-hidden="true">
                          <span className="block h-3 rounded-r" style={{ width: `${Math.max(1, (x.amount / maxAmt) * 100)}%`, background: x.amount ? color : "transparent" }} />
                        </span>
                      )}
                      <span className="shrink-0 text-[#3f474b]">
                        {hasMoney ? (x.amount ? `${money(x.amount)}, ` : "no amount, ") : ""}
                        {plural(x.records, "record")}, {span(x.first, x.last)}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
            {!f && list.length > SHOW_FIRST && (
              <button type="button" className="btn-bevel mt-3 !py-1 text-sm" onClick={() => setAll((v) => !v)} aria-expanded={all}>
                {all ? `Show the first ${SHOW_FIRST}` : `Show all ${list.length}${grp.others > grp.list.length ? ` of ${grp.others}` : ""}`}
              </button>
            )}
          </>
        )}
      </div>
    </details>
  );
}
