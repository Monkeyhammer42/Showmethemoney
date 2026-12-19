import * as React from "react";
import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Container, PageIntro } from "@/components/shared";
import { downloadCsv, formatAmount } from "@/lib/connections";

/**
 * Donations to each party over time: small multiples, one per party, A to Z.
 * Bars are quarters, stacked by donor type. Colours are the first five validated categorical
 * slots (adjacent pairs pass); the lighter ones fall below 3:1, so a legend and a table back them up.
 */

const GROUPS = [
  { key: "People", color: "#257de0" },
  { key: "Companies", color: "#f47230" },
  { key: "Trade unions", color: "#00b894" },
  { key: "Public funds", color: "#f2a600" },
  { key: "Other donors", color: "#ee7fac" },
] as const;
type G = (typeof GROUPS)[number]["key"];
type Quarter = { q: string; groups: Partial<Record<G, { amount: number; count: number }>> };
type Party = { name: string; slug: string | null; total: number; count: number; quarters: Quarter[] };
type Data = { parties: Party[]; firstQuarter: string | null; lastQuarter: string | null; otherRecipients: { count: number; amount: number } };

const QN = ["Jan to Mar", "Apr to Jun", "Jul to Sep", "Oct to Dec"];
const qLabel = (q: string) => `${QN[Math.floor((Number(q.slice(5, 7)) - 1) / 3)]} ${q.slice(0, 4)}`;
const qEnd = (q: string) => {
  const y = Number(q.slice(0, 4));
  const m = Number(q.slice(5, 7)) + 2;
  return `${y}-${String(m).padStart(2, "0")}-${m === 3 || m === 12 ? 31 : 30}`;
};
const short = (n: number) => (n >= 1e6 ? `£${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}m` : n >= 1e3 ? `£${Math.round(n / 1e3)}k` : `£${Math.round(n)}`);

function allQuarters(y0: number, y1: number) {
  const out: string[] = [];
  for (let y = y0; y <= y1; y++) for (const m of ["01", "04", "07", "10"]) out.push(`${y}-${m}-01`);
  return out;
}

function SmallChart({ p, quarters, shown, max, onHover, onPick }: { p: Party; quarters: string[]; shown: Set<G>; max: number; onHover: (h: { x: number; y: number; q: Quarter | null; qs: string } | null) => void; onPick: (q: string) => void }) {
  const W = 320;
  const H = 110;
  const top = 14;
  const base = H - 18;
  const step = W / quarters.length;
  const bw = Math.max(1.5, step - (step > 4 ? 1.5 : 0.5));
  const byQ = new Map(p.quarters.map((q) => [q.q, q]));
  const firstYear = quarters[0].slice(0, 4);
  const lastYear = quarters[quarters.length - 1].slice(0, 4);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={`Bar chart of donations to ${p.name} per quarter, ${firstYear} to ${lastYear}. The same figures are in the table below it.`}>
      <line x1={0} x2={W} y1={base} y2={base} stroke="#b1b4b6" />
      <text x={0} y={10} fontSize={10} fill="#505a5f">
        {short(max)}
      </text>
      <line x1={0} x2={W} y1={top} y2={top} stroke="#eeeeee" />
      <text x={0} y={H - 4} fontSize={10} fill="#505a5f">
        {firstYear}
      </text>
      <text x={W} y={H - 4} fontSize={10} fill="#505a5f" textAnchor="end">
        {lastYear}
      </text>
      {quarters.map((qs, i) => {
        const q = byQ.get(qs);
        let y = base;
        const segs: React.ReactNode[] = [];
        for (const g of GROUPS) {
          if (!shown.has(g.key)) continue;
          const v = q?.groups[g.key]?.amount ?? 0;
          if (v <= 0) continue;
          const h = Math.max(0.8, ((base - top) * v) / max);
          y -= h;
          segs.push(<rect key={g.key} x={i * step} y={y} width={bw} height={Math.max(0.5, h - 0.6)} fill={g.color} />);
        }
        return (
          <g key={qs} style={{ cursor: q ? "pointer" : "default" }} onMouseEnter={() => onHover({ x: i * step + bw / 2, y, q: q ?? null, qs })} onClick={() => q && onPick(qs)}>
            <rect x={i * step} y={top} width={step} height={base - top} fill="transparent" />
            {segs}
          </g>
        );
      })}
    </svg>
  );
}

export default function MoneyOverTimePage() {
  const q = useQuery({
    queryKey: ["money-over-time"],
    queryFn: async () => ((await (await fetch("/api/money-over-time")).json()).data ?? null) as Data | null,
    staleTime: 10 * 60_000,
  });
  const [, navigate] = useLocation();
  const [from, setFrom] = React.useState<number | null>(null);
  const [to, setTo] = React.useState<number | null>(null);
  const [shown, setShown] = React.useState<Set<G>>(new Set(GROUPS.map((g) => g.key)));
  const [sameScale, setSameScale] = React.useState(false);
  const [filter, setFilter] = React.useState("");
  const [hover, setHover] = React.useState<{ party: string; x: number; y: number; q: Quarter | null; qs: string } | null>(null);
  const d = q.data;

  const years = d?.firstQuarter && d.lastQuarter ? Array.from({ length: Number(d.lastQuarter.slice(0, 4)) - Number(d.firstQuarter.slice(0, 4)) + 1 }, (_, i) => Number(d.firstQuarter!.slice(0, 4)) + i) : [];
  const y0 = from ?? Math.max(years[0] ?? 0, (years[years.length - 1] ?? 0) - 5);
  const y1 = to ?? years[years.length - 1] ?? 0;
  const quarters = years.length ? allQuarters(y0, y1) : [];
  const inRange = (qs: string) => Number(qs.slice(0, 4)) >= y0 && Number(qs.slice(0, 4)) <= y1;
  const sumQ = (qq: Quarter) => GROUPS.reduce((a, g) => a + (shown.has(g.key) ? qq.groups[g.key]?.amount ?? 0 : 0), 0);
  const parties = (d?.parties ?? [])
    .filter((p) => !filter.trim() || p.name.toLowerCase().includes(filter.trim().toLowerCase()))
    .map((p) => {
      const qs = p.quarters.filter((x) => inRange(x.q));
      return { p, qs, total: qs.reduce((a, x) => a + sumQ(x), 0), count: qs.reduce((a, x) => a + GROUPS.reduce((b, g) => b + (shown.has(g.key) ? x.groups[g.key]?.count ?? 0 : 0), 0), 0) };
    })
    .filter((x) => x.count > 0);
  const nameCount = new Map<string, number>();
  for (const x of d?.parties ?? []) nameCount.set(x.name, (nameCount.get(x.name) ?? 0) + 1);
  const globalMax = Math.max(1, ...parties.flatMap((x) => x.qs.map(sumQ)));
  const toggle = (g: G) => setShown((s) => {
    const n = new Set(s);
    if (n.has(g)) n.delete(g);
    else n.add(g);
    return n.size ? n : s;
  });
  const sel = "mt-1 block border-2 border-[#0b0c0c] bg-white px-2 py-1 font-normal";

  const csv = () =>
    downloadCsv(
      "donations-to-parties-by-quarter.csv",
      ["Party", "Quarter starting", ...GROUPS.flatMap((g) => [`${g.key} (£)`, `${g.key} (donations)`])],
      parties.flatMap(({ p, qs }) => qs.map((x) => [p.name, x.q, ...GROUPS.flatMap((g) => [x.groups[g.key]?.amount ?? 0, x.groups[g.key]?.count ?? 0])])),
    );

  return (
    <Container className="py-12 min-w-0">
      <PageIntro
        title="Donations to parties over time"
        description="What each party reported receiving, quarter by quarter, split by who gave it. Parties are A to Z. Tap a bar to see the donations behind it."
      />
      <dl className="mb-6 grid max-w-5xl gap-3 md:grid-cols-2">
        <div className="border-l-4 border-[#1d70b8] bg-[#f3f2f1] p-4 text-sm leading-relaxed">
          <dt className="font-bold">Why this is worth knowing</dt>
          <dd className="mt-1">
            Parties must report donations over £11,180 to the Electoral Commission each quarter, so the public can see who funds them. Seeing it over time shows when money
            arrived and from which kinds of donor.
          </dd>
        </div>
        <div className="border-l-4 border-[#b58800] bg-[#fff7d6] p-4 text-sm leading-relaxed">
          <dt className="font-bold">What this cannot tell you</dt>
          <dd className="mt-1">
            Only reportable donations are included; smaller ones are not.
            {d?.firstQuarter ? ` This site holds donations from ${d.firstQuarter.slice(0, 4)} onwards; earlier ones are on the Electoral Commission's own site.` : ""} Dates are when the party accepted the donation, and reports come in quarterly batches, so peaks
            often follow elections or reporting deadlines. Public funds are state money (such as support for opposition parties), not gifts. Bigger bars are not a
            judgement of any party.
          </dd>
        </div>
      </dl>

      {q.isLoading && (
        <p className="flex items-center gap-2">
          <Loader2 className="h-5 w-5 animate-spin" /> Loading donations…
        </p>
      )}
      {q.isError && <p>The chart could not be loaded. Try again later.</p>}

      {d && years.length > 0 && (
        <>
          <div className="mb-4 flex flex-wrap items-end gap-4 text-sm">
            <label className="font-bold">
              From
              <select className={sel} value={y0} onChange={(e) => setFrom(Number(e.target.value))}>
                {years.filter((y) => y <= y1).map((y) => <option key={y}>{y}</option>)}
              </select>
            </label>
            <label className="font-bold">
              To
              <select className={sel} value={y1} onChange={(e) => setTo(Number(e.target.value))}>
                {years.filter((y) => y >= y0).map((y) => <option key={y}>{y}</option>)}
              </select>
            </label>
            <label className="font-bold">
              Party
              <input className={sel} value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by name" />
            </label>
            <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
              <legend className="font-bold">Donors to show</legend>
              {GROUPS.map((g) => (
                <label key={g.key} className="flex items-center gap-1.5">
                  <input type="checkbox" checked={shown.has(g.key)} onChange={() => toggle(g.key)} />
                  <span aria-hidden="true" className="inline-block h-3 w-3" style={{ background: g.color }} />
                  {g.key}
                </label>
              ))}
            </fieldset>
            <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
              <legend className="font-bold">Scale</legend>
              <label className="flex items-center gap-1.5">
                <input type="radio" name="scale" checked={sameScale} onChange={() => setSameScale(true)} /> Same for every party
              </label>
              <label className="flex items-center gap-1.5">
                <input type="radio" name="scale" checked={!sameScale} onChange={() => setSameScale(false)} /> Each party's own
              </label>
            </fieldset>
            <button type="button" className="btn-bevel !py-1" onClick={csv}>
              Download (CSV)
            </button>
          </div>
          {!sameScale && (
            <p className="mb-3 border-l-4 border-[#b58800] bg-[#fff7d6] p-2 text-sm">Each chart has its own scale, so bar heights cannot be compared between parties. Read the figure at the top left of each chart, or choose “Same for every party”. On one scale, a few very large donations make most other bars too small to see.</p>
          )}
          <p className="mb-4 text-sm">
            {parties.length} {parties.length === 1 ? "party" : "parties"} with reported donations from {y0} to {y1}.
            {d.otherRecipients.count > 0 && ` ${d.otherRecipients.count.toLocaleString("en-GB")} donations to people and groups that are not registered parties (such as MPs and local associations) are not in these charts.`}
          </p>

          <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {parties.map(({ p, qs, total, count }) => {
              const max = sameScale ? globalMax : Math.max(1, ...qs.map(sumQ));
              const h = hover?.party === p.name ? hover : null;
              return (
                <li key={`${p.name}|${p.slug}`} className="relative border border-[#b1b4b6] bg-white p-3" onMouseLeave={() => setHover(null)}>
                  <h2 className="font-bold leading-tight">
                    {p.slug ? (
                      <Link href={`/organisation/${p.slug}`} className="link">
                        {p.name}
                      </Link>
                    ) : (
                      p.name
                    )}
                  </h2>
                  {(nameCount.get(p.name) ?? 0) > 1 && <p className="text-xs text-[#505a5f]">Another page has the same name. They are kept apart because the register lists them separately.</p>}
                  <p className="mb-1 text-sm text-[#3f474b]">
                    {formatAmount(total)} from {count.toLocaleString("en-GB")} {count === 1 ? "donation" : "donations"}
                  </p>
                  <SmallChart
                    p={p}
                    quarters={quarters}
                    shown={shown}
                    max={max}
                    onHover={(x) => setHover(x ? { party: p.name, ...x } : null)}
                    onPick={(qq) => p.slug && navigate(`/records?recordType=donation&party=${encodeURIComponent(p.slug)}&dateFrom=${qq}&dateTo=${qEnd(qq)}`)}
                  />
                  {h && (
                    <div className="pointer-events-none absolute z-10 w-60 border border-[#0b0c0c] bg-white p-2 text-xs shadow" style={{ left: `min(${(h.x / 320) * 100}%, calc(100% - 15rem))`, top: "4.5rem" }}>
                      <p className="font-bold">{qLabel(h.qs)}</p>
                      {!h.q || sumQ(h.q) === 0 ? (
                        <p>No reported donations.</p>
                      ) : (
                        <>
                          {GROUPS.filter((g) => shown.has(g.key) && h.q!.groups[g.key]).map((g) => (
                            <p key={g.key}>
                              <span aria-hidden="true" className="mr-1 inline-block h-2 w-2" style={{ background: g.color }} />
                              {g.key}: {formatAmount(h.q!.groups[g.key]!.amount)} ({h.q!.groups[g.key]!.count})
                            </p>
                          ))}
                          <p className="mt-1 text-[#505a5f]">Click to list these donations.</p>
                        </>
                      )}
                    </div>
                  )}
                  <details className="mt-1 text-xs">
                    <summary className="link cursor-pointer">Show as a table</summary>
                    <table className="mt-1 w-full text-left">
                      <thead>
                        <tr>
                          <th scope="col">Year</th>
                          {GROUPS.filter((g) => shown.has(g.key)).map((g) => (
                            <th key={g.key} scope="col">
                              {g.key}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {Array.from({ length: y1 - y0 + 1 }, (_, i) => y0 + i).map((y) => {
                          const yq = qs.filter((x) => Number(x.q.slice(0, 4)) === y);
                          return (
                            <tr key={y}>
                              <th scope="row">{y}</th>
                              {GROUPS.filter((g) => shown.has(g.key)).map((g) => (
                                <td key={g.key}>{short(yq.reduce((a, x) => a + (x.groups[g.key]?.amount ?? 0), 0))}</td>
                              ))}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </details>
                </li>
              );
            })}
          </ul>
          <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-label="Key">
            {GROUPS.map((g) => (
              <li key={g.key} className="flex items-center gap-1.5">
                <span aria-hidden="true" className="inline-block h-3 w-3" style={{ background: g.color }} />
                {g.key}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-[#505a5f]">Source: Electoral Commission donations register. Amounts as reported. Not a ranking, score or suggestion of wrongdoing.</p>
        </>
      )}
    </Container>
  );
}
