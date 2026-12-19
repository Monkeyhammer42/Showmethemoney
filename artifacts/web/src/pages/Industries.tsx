import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Container, PageIntro } from "@/components/shared";
import { downloadCsv, formatAmount } from "@/lib/connections";
import { ShareCardButton } from "@/components/ShareCard";

type Row = { industry: string; code: string; who: string; whoType?: string; year: number | null; count: number; total: number };
type Part = { rows: Row[]; companies: number; withIndustry: number };
type Data = { donations: Part; contracts: Part };

const sel = "mt-1 block w-full max-w-xs border-2 border-[#0b0c0c] bg-white px-2 py-1.5 font-normal";

/** Horizontal bars, industries A to Z (not ordered by size), one colour, value written at each bar's end. */
function Bars({ rows, label, color }: { rows: { industry: string; count: number; total: number }[]; label: string; color: string }) {
  const max = Math.max(1, ...rows.map((r) => r.total));
  if (!rows.length) return <p className="text-sm">Nothing for this choice.</p>;
  return (
    <figure>
      <ul className="space-y-2" aria-label={label}>
        {rows.map((r) => (
          <li key={r.industry} className="grid gap-1 sm:grid-cols-[minmax(10rem,18rem)_1fr] sm:items-center">
            <span className="text-sm">{r.industry}</span>
            <span className="flex items-center gap-2 min-w-0" title={`${r.industry}: ${formatAmount(r.total)} stated across ${r.count} records`}>
              <span className="block h-4 rounded-r-[4px]" style={{ width: `${Math.max(0.5, (r.total / max) * 80)}%`, background: color }} aria-hidden="true" />
              <span className="whitespace-nowrap text-sm">
                {formatAmount(r.total)} <span className="text-[#505a5f]">({r.count} {r.count === 1 ? "record" : "records"})</span>
              </span>
            </span>
          </li>
        ))}
      </ul>
      <figcaption className="mt-2 text-xs text-[#505a5f]">{label}. Industries are listed A to Z, not by size. Amounts are as stated in the records.</figcaption>
    </figure>
  );
}

function Section({ title, part, whoLabel, allLabel, color, intro, fileName }: { title: string; part: Part; whoLabel: string; allLabel: string; color: string; intro: string; fileName: string }) {
  const years = [...new Set(part.rows.map((r) => r.year).filter((y): y is number => y != null))].sort((a, b) => a - b);
  const whos = [...new Set(part.rows.map((r) => r.who))].sort((a, b) => a.localeCompare(b));
  const [who, setWho] = React.useState("");
  const [from, setFrom] = React.useState<number | "">("");
  const [to, setTo] = React.useState<number | "">("");
  const [known, setKnown] = React.useState(true);
  const rows = part.rows.filter(
    (r) => (!who || r.who === who) && (from === "" || (r.year ?? 0) >= from) && (to === "" || (r.year ?? 9999) <= to) && (!known || r.code !== "?"),
  );
  const byInd = new Map<string, { industry: string; count: number; total: number }>();
  for (const r of rows) {
    if (!byInd.has(r.industry)) byInd.set(r.industry, { industry: r.industry, count: 0, total: 0 });
    const x = byInd.get(r.industry)!;
    x.count += r.count;
    x.total += r.total;
  }
  const bars = [...byInd.values()].sort((a, b) => a.industry.localeCompare(b.industry));
  const id = title.toLowerCase().replace(/[^a-z]+/g, "-");
  return (
    <section aria-labelledby={id} className="mb-12">
      <h2 id={id} className="text-2xl font-serif font-bold">
        {title}
      </h2>
      <p className="mt-2 max-w-3xl text-sm">{intro}</p>
      <p className="mt-2 text-sm">
        Companies House gives an industry for {part.withIndustry.toLocaleString("en-GB")} of the {part.companies.toLocaleString("en-GB")} companies here. The rest show as
        "Industry not known" when that box is unticked.
      </p>
      <div className="my-4 flex flex-wrap items-end gap-4 text-sm">
        <label className="font-bold">
          {whoLabel}
          <select className={sel} value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">{allLabel}</option>
            {whos.map((w) => (
              <option key={w}>{w}</option>
            ))}
          </select>
        </label>
        <label className="font-bold">
          From
          <select className={sel} value={from} onChange={(e) => setFrom(e.target.value ? Number(e.target.value) : "")}>
            <option value="">Earliest</option>
            {years.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </label>
        <label className="font-bold">
          To
          <select className={sel} value={to} onChange={(e) => setTo(e.target.value ? Number(e.target.value) : "")}>
            <option value="">Latest</option>
            {years.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={known} onChange={(e) => setKnown(e.target.checked)} /> Only companies with a known industry
        </label>
      </div>
      <Bars rows={bars} label={`${title}${who ? `, ${who}` : ""}${from || to ? `, ${from || "earliest"} to ${to || "latest"}` : ""}`} color={color} />
      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          className="border border-[#0b0c0c] bg-white px-3 py-2 text-sm font-bold hover:bg-[#f3f2f1]"
          onClick={() =>
            downloadCsv(
              `${fileName}.csv`,
              ["Industry", whoLabel, "Year", "Records", "Amount stated"],
              rows.map((r) => [r.industry, r.who, r.year, r.count, r.total]),
            )
          }
        >
          Download as a spreadsheet (CSV)
        </button>
        <ShareCardButton
          title={`${title}${who ? `: ${who}` : ""}`}
          facts={bars.filter((b) => b.total).slice(0, 6).map((b) => `${b.industry}: ${formatAmount(b.total)} stated (${b.count} ${b.count === 1 ? "record" : "records"})`)}
          fileName={fileName}
        />
      </div>
    </section>
  );
}

export function IndustriesPage() {
  const q = useQuery({
    queryKey: ["industries"],
    queryFn: async () => {
      const r = await fetch("/api/industries");
      if (!r.ok) throw new Error("Could not load");
      return (await r.json()).data as Data;
    },
    staleTime: 10 * 60_000,
  });
  return (
    <Container className="py-10">
      <PageIntro
        title="Industries"
        description="Which industries the companies that gave donations, and the companies that hold public contracts, work in. The industry is the one each company gives Companies House."
      />
      <div className="mb-8 max-w-3xl border-l-4 border-[#b58800] bg-[#fff7d6] p-4 text-sm leading-relaxed">
        Only companies are included, not individuals or other donors. A company's industry is the first one it lists with Companies House. Totals are the amounts
        stated in the records. This does not suggest that any industry or company acted wrongly.
      </div>
      {q.isLoading && (
        <p className="flex items-center gap-2 text-sm" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
        </p>
      )}
      {q.isError && <p role="alert">Could not load the industries.</p>}
      {q.data && (
        <>
          <Section
            title="Donations from companies, by industry"
            part={q.data.donations}
            whoLabel="Received by"
            allLabel="Everyone who received donations"
            color="#257de0"
            intro="Donations reported to the Electoral Commission by companies, grouped by the industry each company gives Companies House."
            fileName="donations-by-industry"
          />
          <Section
            title="Public contracts, by the supplier's industry"
            part={q.data.contracts}
            whoLabel="Awarded by"
            allLabel="Every public body"
            color="#f47230"
            intro="Contract awards from Contracts Finder to companies on this site, grouped by the supplier's industry."
            fileName="contracts-by-industry"
          />
        </>
      )}
    </Container>
  );
}
