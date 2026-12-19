import * as React from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Container, PageIntro } from "@/components/shared";
import { downloadCsv, formatAmount } from "@/lib/connections";
import { getPersonRoute } from "@/lib/routes";

type Pay = {
  id: number;
  kind: string;
  date: string | null;
  start: string | null;
  end: string | null;
  regularity: string | null;
  value: number | null;
  hours: number | null;
  hoursPeriod: string | null;
  hoursDetails: string | null;
  paymentType: string | null;
  description: string | null;
  donated: boolean | null;
};
type Job = { id: number; payer: string | null; business: string | null; title: string | null; payments: Pay[] };
export type SecondJobsPerson = { name: string; slug: string | null; party: string | null; jobs: Job[]; adHocTotal: number; adHocHours: number; ongoing: number };

function day(d: string | null) {
  if (!d) return "";
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? d : x.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
const hrs = (h: number | null) => (h == null ? "hours not given" : `${h.toLocaleString("en-GB")} ${h === 1 ? "hour" : "hours"}`);

function payText(p: Pay) {
  if (p.kind === "Ongoing") {
    const per = p.regularity ? p.regularity.toLowerCase() : "regular";
    return `${p.value != null ? formatAmount(p.value) : "Amount not given"} ${per}, ${hrs(p.hours)}${p.hoursPeriod ? ` ${p.hoursPeriod.toLowerCase()}` : ""}, from ${day(p.start) || "date not given"}${p.end ? ` to ${day(p.end)}` : " (no end date given)"}`;
  }
  return `${day(p.date) || "Date not given"}: ${p.value != null ? formatAmount(p.value) : "amount not given"}, ${hrs(p.hours)}`;
}

/** One MP's second jobs, as declared. Used on the Second jobs page and on "your MP". */
export function SecondJobsCard({ p, headingLevel = 2 }: { p: SecondJobsPerson; headingLevel?: 2 | 3 }) {
  const H = headingLevel === 2 ? "h2" : "h3";
  return (
    <div className="border border-[#b1b4b6] bg-white p-4 min-w-0">
      <H className="text-lg font-bold">
        {p.slug ? (
          <Link href={getPersonRoute(p.slug)} className="link">
            {p.name}
          </Link>
        ) : (
          p.name
        )}
        {p.party && <span className="font-normal text-[#3f474b]"> ({p.party})</span>}
      </H>
      <p className="mt-1 text-sm">
        {p.adHocTotal > 0 && `One-off payments declared: ${formatAmount(p.adHocTotal)} for ${p.adHocHours.toLocaleString("en-GB")} hours of work. `}
        {p.ongoing > 0 && `${p.ongoing} regular paid ${p.ongoing === 1 ? "role" : "roles"} declared.`}
      </p>
      <ul className="mt-3 space-y-3">
        {p.jobs.map((j) => (
          <li key={j.id} className="border-t border-[#b1b4b6] pt-2">
            <p className="font-bold break-words">
              {j.payer ?? "Payer not named"}
              {j.title && <span className="font-normal"> – {j.title}</span>}
            </p>
            {j.business && <p className="text-xs text-[#505a5f] break-words">{j.business}</p>}
            <ul className="mt-1 space-y-1 text-sm">
              {j.payments.map((pay) => (
                <li key={pay.id}>
                  {payText(pay)}
                  {pay.donated && <span className="text-[#3f474b]"> – declared as given to charity or another recipient</span>}
                  {pay.paymentType && pay.paymentType !== "Monetary" && <span className="text-[#3f474b]"> – {pay.paymentType.toLowerCase()}</span>}
                  {pay.description && <span className="block text-xs text-[#505a5f]">{pay.description}</span>}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SecondJobsPage() {
  const q = useQuery({
    queryKey: ["second-jobs"],
    queryFn: async () => {
      const r = await fetch("/api/second-jobs");
      if (!r.ok) throw new Error("Could not load");
      return (await r.json()).data as SecondJobsPerson[];
    },
    staleTime: 10 * 60_000,
  });
  const [f, setF] = React.useState("");
  const [party, setParty] = React.useState("");
  const all = q.data ?? [];
  const parties = [...new Set(all.map((p) => p.party).filter(Boolean) as string[])].sort();
  const shown = all.filter((p) => (!party || p.party === party) && (!f || [p.name, ...p.jobs.map((j) => j.payer ?? "")].some((x) => x.toLowerCase().includes(f.toLowerCase()))));
  const csv = () =>
    downloadCsv(
      "mps-second-jobs.csv",
      ["MP", "Party", "Payer", "Payer's business", "Role", "Kind", "Date received", "Start", "End", "Regularity", "Amount", "Hours", "Hours period", "Given away", "Description"],
      shown.flatMap((p) =>
        p.jobs.flatMap((j) =>
          j.payments.map((x) => [p.name, p.party, j.payer, j.business, j.title, x.kind, x.date, x.start, x.end, x.regularity, x.value, x.hours, x.hoursPeriod, x.donated ? "Yes" : "No", x.description]),
        ),
      ),
    );
  return (
    <Container className="py-10">
      <PageIntro
        title="MPs' second jobs"
        description="Paid work outside Parliament that MPs have declared in the Register of Members' Financial Interests: who paid, how much, and the hours, exactly as declared."
      />
      <dl className="mb-8 grid max-w-5xl gap-3 md:grid-cols-2">
        <div className="border-l-4 border-[#1d70b8] bg-[#f3f2f1] p-4 text-sm leading-relaxed">
          <dt className="font-bold">Why this is worth knowing</dt>
          <dd className="mt-1">MPs must declare paid work outside Parliament, with the amount and the hours, so the public can see who pays them besides the taxpayer.</dd>
        </div>
        <div className="border-l-4 border-[#b58800] bg-[#fff7d6] p-4 text-sm leading-relaxed">
          <dt className="font-bold">What this cannot tell you</dt>
          <dd className="mt-1">
            Amounts and hours are as the MP declared them. Some payments are given straight to charity; those are marked. Regular roles are shown per payment period and
            are not added up into a yearly figure. MPs are listed A to Z; this is not a league table and does not suggest wrongdoing.
          </dd>
        </div>
      </dl>
      {q.isLoading && (
        <p className="flex items-center gap-2 text-sm" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
        </p>
      )}
      {q.isError && <p role="alert">Could not load second jobs.</p>}
      {q.data && (
        <>
          <div className="mb-4 flex flex-wrap items-end gap-4 text-sm">
            <label className="block font-bold">
              Filter by MP or payer
              <input value={f} onChange={(e) => setF(e.target.value)} className="mt-1 block w-full max-w-xs border-2 border-[#0b0c0c] px-2 py-1.5 font-normal" />
            </label>
            <label className="block font-bold">
              Party
              <select value={party} onChange={(e) => setParty(e.target.value)} className="mt-1 block border-2 border-[#0b0c0c] bg-white px-2 py-1.5 font-normal">
                <option value="">All parties</option>
                {parties.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <button type="button" onClick={csv} className="border border-[#0b0c0c] bg-white px-3 py-2 font-bold hover:bg-[#f3f2f1]">
              Download as a spreadsheet (CSV)
            </button>
            <p role="status">{shown.length} MPs</p>
          </div>
          {all.length === 0 ? (
            <p className="border border-[#b1b4b6] bg-white p-4 text-sm">No second jobs in our data yet. They are added by the next import.</p>
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {shown.map((p) => (
                <li key={p.slug ?? p.name} id={p.slug ?? undefined} className="scroll-mt-24">
                  <SecondJobsCard p={p} />
                </li>
              ))}
            </ul>
          )}
          <p className="mt-6 text-xs text-[#505a5f]">Source: Register of Members' Financial Interests (interests-api.parliament.uk), categories 1, 1.1 and 1.2.</p>
        </>
      )}
    </Container>
  );
}
