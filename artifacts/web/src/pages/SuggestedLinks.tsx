import * as React from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Container, PageIntro } from "@/components/shared";
import { downloadCsv } from "@/lib/connections";
import { getPersonRoute, getRecordRoute } from "@/lib/routes";
import { shortDate } from "@/lib/format";
import { useReportIssue } from "@/contexts/ReportIssueContext";

type Ref = { name: string; slug: string | null };
type Data = {
  namedInRecords: { person: Ref; org: Ref; orgs: Ref[]; namesAsWritten: string[]; kinds: string[]; count: number; first: string | null; last: string | null; recordIds: number[] }[];
  companiesHouse: { person: Ref; officerName: string; role: string; company: Ref; appointed: string | null; resigned: string | null; status: string }[];
  sameName: { orgs: Ref[] }[];
  builtAt: string;
};

const Suggested = () => (
  <span className="mr-1 inline-block border border-dashed border-[#6f4d00] bg-[#fff7e0] px-1 text-xs font-bold text-[#0b0c0c]">Suggested</span>
);
const PersonLink = ({ r }: { r: Ref }) => (r.slug ? <Link href={getPersonRoute(r.slug)} className="link font-bold">{r.name}</Link> : <strong>{r.name}</strong>);
const OrgLink = ({ r }: { r: Ref }) => (r.slug ? <Link href={`/organisation/${r.slug}`} className="link font-bold">{r.name}</Link> : <strong>{r.name}</strong>);
const years = (a: string | null, b: string | null) => (!a ? "no date given" : a.slice(0, 4) === b?.slice(0, 4) ? a.slice(0, 4) : `${a.slice(0, 4)} to ${b?.slice(0, 4)}`);
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

function Section({ id, title, count, why, limits, onCsv, children }: { id: string; title: string; count: number; why: string; limits: string; onCsv: () => void; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="mb-10">
      <h2 id={id} className="text-2xl font-bold">
        {title} <span className="font-normal text-[#505a5f]">({count.toLocaleString("en-GB")})</span>
      </h2>
      <dl className="my-3 grid max-w-5xl gap-3 md:grid-cols-2">
        <div className="border-l-4 border-[#1d70b8] bg-[#f3f2f1] p-3 text-sm leading-relaxed">
          <dt className="font-bold">Why this is suggested</dt>
          <dd className="mt-1">{why}</dd>
        </div>
        <div className="border-l-4 border-[#b58800] bg-[#fff7d6] p-3 text-sm leading-relaxed">
          <dt className="font-bold">What would confirm or rule it out</dt>
          <dd className="mt-1">{limits}</dd>
        </div>
      </dl>
      <button type="button" className="btn-bevel mb-3 !py-1 text-sm" onClick={onCsv}>
        Download this list (CSV)
      </button>
      {children}
    </section>
  );
}

export default function SuggestedLinksPage() {
  const q = useQuery({
    queryKey: ["suggested-links"],
    queryFn: async () => ((await (await fetch("/api/suggested-links")).json()).data ?? null) as Data | null,
    staleTime: 5 * 60_000,
  });
  const [filter, setFilter] = React.useState("");
  const { setReportSubject, openDialog } = useReportIssue();
  const tellUs = () => {
    setReportSubject({ subjectType: "other", subjectId: null });
    openDialog();
  };
  const f = filter.trim().toLowerCase();
  const has = (...xs: (string | null | undefined)[]) => !f || xs.some((x) => x?.toLowerCase().includes(f));
  const d = q.data;
  const named = d?.namedInRecords.filter((r) => has(r.person.name, r.org.name, ...r.namesAsWritten)) ?? [];
  const ch = d?.companiesHouse.filter((r) => has(r.person.name, r.officerName, r.company.name)) ?? [];
  const same = d?.sameName.filter((g) => has(...g.orgs.map((o) => o.name))) ?? [];
  const SHOW = 150;

  return (
    <Container className="py-12 min-w-0">
      <PageIntro
        title="Suggested links to check"
        description="Places where two things in the records may be the same, or may be linked, but the sources give no shared ID. None of these is confirmed. Each shows what it rests on so you can check it."
      />
      <div className="mb-6 max-w-3xl border-2 border-dashed border-[#6f4d00] bg-[#fff7e0] p-4 text-sm leading-relaxed">
        <p className="font-bold">These are name matches, not facts.</p>
        <p className="mt-1">
          Two names being the same does not prove they are the same person or body, and a suggested link does not suggest wrongdoing. Nothing here is merged. Suggestions
          also appear in Connections, labelled "name match only". If you know one is right or wrong,{" "}
          <button type="button" className="link font-bold" onClick={tellUs}>
            tell us
          </button>
          .
        </p>
      </div>
      <label className="mb-8 block max-w-md text-sm font-bold">
        Filter by name
        <input className="mt-1 block w-full border-2 border-[#0b0c0c] bg-white px-2 py-1 font-normal" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="e.g. Sky, Starmer" />
      </label>

      {q.isLoading && (
        <p className="flex items-center gap-2">
          <Loader2 className="h-5 w-5 animate-spin" /> Loading suggestions…
        </p>
      )}
      {q.isError && <p>The suggestions could not be loaded. Try again later.</p>}

      {d && (
        <>
          <Section
            id="named-in-records"
            title="Organisations named in ministers' gifts, hospitality and meetings"
            count={named.length}
            why="Ministers' transparency data names who gave a gift or hospitality, or who was met, only as written. Where that name is the same as an organisation page here (ignoring capitals, spaces, punctuation and Ltd or PLC), the two may be the same body."
            limits="The department that published the record, or the organisation itself, can say whether they are the same. A different body with the same name would rule it out."
            onCsv={() =>
              downloadCsv(
                "suggested-links-named-in-records.csv",
                ["Person", "Organisation page", "Name as written in the record", "Kinds", "Records", "First", "Last", "Status"],
                named.map((r) => [r.person.name, r.org.name, r.namesAsWritten.join("; "), r.kinds.join("; "), r.count, r.first ?? "", r.last ?? "", "Suggested (name match only)"]),
              )
            }
          >
            <ul className="space-y-2">
              {named.slice(0, SHOW).map((r) => (
                <li key={`${r.person.slug}|${r.org.slug}|${r.org.name}`} className="border border-[#b1b4b6] bg-white p-3 text-sm">
                  <Suggested />
                  <PersonLink r={r.person} /> and <OrgLink r={r.org} />
                  {r.orgs.length > 1 && (
                    <span className="text-[#505a5f]">
                      {" "}(this name has {r.orgs.length} pages here:{" "}
                      {r.orgs.map((o, i) => (
                        <span key={`${o.slug}-${i}`}>
                          {i > 0 && ", "}
                          {o.slug ? <Link href={`/organisation/${o.slug}`} className="link">page {i + 1}</Link> : `page ${i + 1}`}
                        </span>
                      ))}
                      )
                    </span>
                  )}
                  <p className="mt-1">
                    {plural(r.count, "record")} ({r.kinds.map((k) => k.toLowerCase()).join(", ")}), {years(r.first, r.last)}, naming "{r.namesAsWritten.join('", "')}".{" "}
                    <Link href={getRecordRoute(r.recordIds[0])} className="link">
                      Open {r.count === 1 ? "the record" : "the first record"}
                    </Link>
                  </p>
                </li>
              ))}
            </ul>
            {named.length > SHOW && <p className="mt-2 text-sm">Showing {SHOW} of {named.length.toLocaleString("en-GB")}. Use the filter or download the list to see the rest.</p>}
          </Section>

          <Section
            id="companies-house"
            title="Company officers with the same name as an MP or peer"
            count={ch.length}
            why="Companies House lists company directors and secretaries by name. Where an officer of a company on this site has the same name as an MP or peer, they may be the same person."
            limits="The MP's or peer's own register of interests, or the officer's date of birth on Companies House, can confirm it. Many people share a name, so most of these may be different people."
            onCsv={() =>
              downloadCsv(
                "suggested-links-companies-house.csv",
                ["MP or peer", "Officer name (Companies House)", "Role", "Company", "Appointed", "Resigned", "Status"],
                ch.map((r) => [r.person.name, r.officerName, r.role, r.company.name, r.appointed ?? "", r.resigned ?? "", "Suggested (name match only)"]),
              )
            }
          >
            {ch.length === 0 ? (
              <p className="text-sm">No unchecked name matches right now.</p>
            ) : (
              <ul className="space-y-2">
                {ch.slice(0, SHOW).map((r, i) => (
                  <li key={i} className="border border-[#b1b4b6] bg-white p-3 text-sm">
                    <Suggested />
                    <PersonLink r={r.person} /> and the {r.role} of <OrgLink r={r.company} />, listed as "{r.officerName}"
                    <p className="mt-1">
                      {r.appointed ? `Appointed ${shortDate(r.appointed)}` : "Appointment date not given"}
                      {r.resigned ? `, resigned ${shortDate(r.resigned)}` : ", no resignation listed"}.
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {ch.length > SHOW && <p className="mt-2 text-sm">Showing {SHOW} of {ch.length.toLocaleString("en-GB")}. Use the filter or download the list to see the rest.</p>}
          </Section>

          <Section
            id="same-name"
            title="Pages with the same name (organisations and donors)"
            count={same.length}
            why="Registers sometimes write the same name in different ways (capitals, spaces, full stops, Ltd, Mr), so one body can end up with more than one page here. The Electoral Commission also often gives one donor more than one donor ID, and each ID has its own page."
            limits="A Companies House number, or the register that published each record, can show whether they are the same body. Two different bodies, or two different people, can share a name."
            onCsv={() => downloadCsv("suggested-links-same-name.csv", ["Pages with the same name", "Status"], same.map((g) => [g.orgs.map((o) => o.name).join("; "), "Suggested (name match only)"]))}
          >
            <ul className="grid gap-2 md:grid-cols-2">
              {same.slice(0, SHOW).map((g, i) => (
                <li key={i} className="border border-[#b1b4b6] bg-white p-3 text-sm">
                  <Suggested />
                  {g.orgs.map((o, j) => (
                    <span key={`${o.slug}-${j}`}>
                      {j > 0 && " · "}
                      <OrgLink r={o} />
                    </span>
                  ))}
                </li>
              ))}
            </ul>
            {same.length > SHOW && <p className="mt-2 text-sm">Showing {SHOW} of {same.length.toLocaleString("en-GB")}. Use the filter or download the list to see the rest.</p>}
          </Section>
          <p className="text-xs text-[#505a5f]">Worked out from the records on {shortDate(d.builtAt)}. Listed A to Z; not a ranking or a judgement.</p>
        </>
      )}
    </Container>
  );
}
