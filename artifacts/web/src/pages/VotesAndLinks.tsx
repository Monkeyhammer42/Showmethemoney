import { shortDate } from "@/lib/format";
import * as React from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Container, PageIntro } from "@/components/shared";
import { NodePicker } from "@/components/connections/NodePicker";
import { InferredTag } from "@/components/connections/LinkFacts";
import { downloadCsv, type ConnectionNode } from "@/lib/connections";
import { getOrganisationRoute, getPersonRoute } from "@/lib/routes";

type Mp = { personId: number; name: string; slug: string; memberId: number; verified: boolean; records: number; summary: string[]; first: string | null; last: string | null; votedInPeriod: boolean };
type Div = { divisionId: number; date: string; title: string; ayeCount: number; noCount: number; linkedAye: number; linkedNo: number; linkedDiffer: number };
type Detail = {
  divisionId: number;
  date: string;
  title: string;
  ayeCount: number;
  noCount: number;
  parties: { party: string; aye: number; no: number }[];
  votes: { personId: number; vote: "Aye" | "No" | null; party: string | null; partyAye: number; partyNo: number; sameAsParty: boolean | null; recordsBefore: number }[];
};
type Data = {
  organisation: { id: number; name: string; slug: string };
  linked: Mp[];
  votesHeld: { from: string; to: string; divisions: number } | null;
  divisions: Div[];
  division: Detail | null;
};

const day = (d: string | null) => (d ? shortDate(new Date(d)) : "no date given");
const params = () => new URLSearchParams(window.location.search);

export default function VotesAndLinksPage() {
  const [org, setOrg] = React.useState<{ slug: string; name: string } | null>(() => {
    const s = params().get("org");
    return s ? { slug: s, name: s } : null;
  });
  const [division, setDivision] = React.useState<number | null>(() => Number(params().get("division")) || null);
  const [text, setText] = React.useState(() => params().get("q") ?? "");
  const [q, setQ] = React.useState(text);
  const [differ, setDiffer] = React.useState(() => params().get("differ") === "1");
  React.useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);
  React.useEffect(() => {
    const p = new URLSearchParams();
    if (org) p.set("org", org.slug);
    if (division) p.set("division", String(division));
    if (q) p.set("q", q);
    if (differ) p.set("differ", "1");
    const s = p.toString();
    window.history.replaceState(null, "", s ? `?${s}` : window.location.pathname);
  }, [org, division, q, differ]);

  const data = useQuery({
    queryKey: ["votes", org?.slug, division, q, differ],
    enabled: !!org,
    queryFn: async () => {
      const p = new URLSearchParams();
      if (division) p.set("division", String(division));
      if (q) p.set("q", q);
      if (differ) p.set("differ", "1");
      const r = await fetch(`/api/votes/organisation/${encodeURIComponent(org!.slug)}?${p}`);
      if (!r.ok) throw new Error(r.status === 404 ? "No organisation with that address" : "Could not load");
      return (await r.json()).data as Data;
    },
    placeholderData: (prev) => prev,
  });
  const d = data.data;
  const pick = (n: ConnectionNode | null) => {
    setDivision(null);
    setOrg(n && n.type === "organisation" && n.slug ? { slug: n.slug, name: n.name } : null);
  };
  const verified = d?.linked.filter((m) => m.verified) ?? [];
  const inferred = d?.linked.filter((m) => !m.verified) ?? [];
  const mpBy = new Map((d?.linked ?? []).map((m) => [m.personId, m]));

  const mpList = (list: Mp[]) => (
    <ul className="space-y-2 text-sm">
      {list.map((m) => (
        <li key={m.personId}>
          <Link href={getPersonRoute(m.slug)} className="link font-bold">
            {m.name}
          </Link>
          {!m.verified && <InferredTag />}: {m.summary.join("; ")}. {m.first ? (m.first === m.last ? `Dated ${day(m.first)}.` : `Dated ${day(m.first)} to ${day(m.last)}.`) : ""}
          {!m.votedInPeriod && <span className="text-[#505a5f]"> No Commons votes held for them in this period.</span>}
        </li>
      ))}
    </ul>
  );

  return (
    <Container className="py-10">
      <PageIntro
        title="Votes and linked organisations"
        description="Pick an organisation to see which MPs have records linked to it, then how those MPs voted in the House of Commons, set beside how their own party voted."
      />
      <dl className="mb-6 grid max-w-5xl gap-3 md:grid-cols-2">
        <div className="border-l-4 border-[#1d70b8] bg-[#f3f2f1] p-4 text-sm leading-relaxed">
          <dt className="font-bold">Why this is worth knowing</dt>
          <dd className="mt-1">
            Gifts, paid work, donations and meetings are declared in one place and votes are published in another. Putting them side by side, with dates, shows whether MPs linked to the
            same organisation voted the same way, and whether that was also the way their party voted.
          </dd>
        </div>
        <div className="border-l-4 border-[#b58800] bg-[#fff7d6] p-4 text-sm leading-relaxed">
          <dt className="font-bold">What this cannot tell you</dt>
          <dd className="mt-1">
            It cannot tell you why anyone voted the way they did, or whether a vote had anything to do with the organisation. Most MPs vote with their party most of the time, so the
            party column matters. Votes do not name organisations: you choose which votes to look at. Only votes since{" "}
            {d?.votesHeld ? day(d.votesHeld.from) : "the 2024 general election"} are held, and only the Commons, not the Lords.
          </dd>
        </div>
      </dl>

      <div className="mb-8 max-w-xl">
        <NodePicker id="votes-org" label="Organisation" value={org ? ({ key: `organisation:${org.slug}`, type: "organisation", id: "", name: d?.organisation.name ?? org.name, slug: org.slug, subtitle: null } as ConnectionNode) : null} onChange={pick} />
        <p className="mt-1 text-xs text-[#505a5f]">Pick an organisation (people and APPGs are not used on this page).</p>
      </div>

      {org && data.isLoading && (
        <p className="flex items-center gap-2 text-sm" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
        </p>
      )}
      {data.error && <p className="text-sm">{(data.error as Error).message}.</p>}

      {d && (
        <>
          <section aria-labelledby="linked" className="mb-8">
            <h2 id="linked" className="mb-2 text-2xl font-serif font-bold">
              MPs with records linked to{" "}
              <Link href={getOrganisationRoute(d.organisation.slug)} className="link">
                {d.organisation.name}
              </Link>
            </h2>
            {!d.linked.length && <p className="text-sm">No records on this site link an MP to this organisation.</p>}
            {verified.length > 0 && (
              <>
                <h3 className="mt-3 mb-1 font-bold">Linked by official records ({verified.length})</h3>
                {mpList(verified)}
              </>
            )}
            {inferred.length > 0 && (
              <>
                <h3 className="mt-4 mb-1 font-bold">Matched by name only ({inferred.length})</h3>
                <p className="mb-1 text-xs text-[#505a5f]">These records name an organisation with the same name; it may not be the same one.</p>
                {mpList(inferred)}
              </>
            )}
          </section>

          {d.linked.some((m) => m.votedInPeriod) && (
            <section aria-labelledby="votes" className="mb-8">
              <h2 id="votes" className="mb-2 text-2xl font-serif font-bold">
                Votes they took part in
              </h2>
              <div className="mb-3 flex flex-wrap items-end gap-4 text-sm">
                <label className="font-bold">
                  Words in the vote&rsquo;s title
                  <input className="mt-1 block border-2 border-[#0b0c0c] bg-white px-2 py-1 font-normal" value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. gambling" />
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={differ} onChange={(e) => setDiffer(e.target.checked)} />
                  Only votes where a linked MP voted differently from most of their party
                </label>
              </div>
              {!d.divisions.length ? (
                <p className="text-sm">No votes match.</p>
              ) : (
                <ul className="divide-y divide-[#b1b4b6] border-y border-[#b1b4b6] text-sm">
                  {d.divisions.map((v) => (
                    <li key={v.divisionId} className={`py-2 ${division === v.divisionId ? "bg-[#fff7d6]" : ""}`}>
                      <button type="button" className="link text-left font-bold" onClick={() => setDivision(v.divisionId)} aria-pressed={division === v.divisionId}>
                        {v.title}
                      </button>
                      <span className="block text-[#3f474b]">
                        {day(v.date)}. Whole House: {v.ayeCount} Aye, {v.noCount} No. Linked MPs: {v.linkedAye} Aye, {v.linkedNo} No
                        {v.linkedDiffer ? `; ${v.linkedDiffer} voted differently from most of their party` : ""}.
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {d.divisions.length === 60 && <p className="mt-1 text-xs">The 60 most recent are shown. Add words from the title to find older ones.</p>}
            </section>
          )}

          {d.division && (
            <section aria-labelledby="one" className="mb-8 border-2 border-[#0b0c0c] bg-white p-4">
              <h2 id="one" className="text-xl font-bold">
                {d.division.title}
              </h2>
              <p className="mb-3 text-sm">
                Vote on {day(d.division.date)}: {d.division.ayeCount} Aye, {d.division.noCount} No.{" "}
                <a className="link" href={`https://votes.parliament.uk/votes/commons/division/${d.division.divisionId}`} target="_blank" rel="noreferrer">
                  The official record of this vote (opens Parliament&rsquo;s site)
                </a>
              </p>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[36rem] text-left text-sm">
                  <caption className="sr-only">How MPs linked to {d.organisation.name} voted, beside their party</caption>
                  <thead>
                    <tr className="border-b-2 border-[#0b0c0c]">
                      <th className="py-1 pr-3">MP</th>
                      <th className="py-1 pr-3">Their vote</th>
                      <th className="py-1 pr-3">Their party in this vote</th>
                      <th className="py-1 pr-3">Same as most of their party?</th>
                      <th className="py-1">Their records with {d.organisation.name} dated on or before this vote</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.division.votes.map((v) => {
                      const m = mpBy.get(v.personId)!;
                      return (
                        <tr key={v.personId} className="border-b border-[#b1b4b6] align-top">
                          <td className="py-1 pr-3">
                            <Link href={getPersonRoute(m.slug)} className="link">
                              {m.name}
                            </Link>
                            {!m.verified && <InferredTag />}
                          </td>
                          <td className="py-1 pr-3 font-bold">{v.vote ?? "No vote recorded"}</td>
                          <td className="py-1 pr-3">{v.party ? `${v.party}: ${v.partyAye} Aye, ${v.partyNo} No` : "–"}</td>
                          <td className="py-1 pr-3">{v.sameAsParty == null ? "–" : v.sameAsParty ? "Yes" : "No, voted differently"}</td>
                          <td className="py-1">
                            {v.recordsBefore} of {m.records}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <details className="mt-3 text-sm">
                <summary className="link cursor-pointer">How every party voted</summary>
                <ul className="mt-2 space-y-0.5">
                  {d.division.parties.map((p) => (
                    <li key={p.party}>
                      {p.party}: {p.aye} Aye, {p.no} No
                    </li>
                  ))}
                </ul>
              </details>
              <button
                type="button"
                className="btn-bevel mt-3 !py-1 text-sm"
                onClick={() =>
                  downloadCsv(
                    `votes-${d.organisation.slug}-${d.division!.divisionId}.csv`,
                    ["MP", "Linked by", "Vote", "Party", "Party Aye", "Party No", "Same as most of party", "Records dated on or before vote", "Records in all"],
                    d.division!.votes.map((v) => {
                      const m = mpBy.get(v.personId)!;
                      return [m.name, m.verified ? "Official records" : "Name only", v.vote ?? "No vote recorded", v.party ?? "", v.partyAye, v.partyNo, v.sameAsParty == null ? "" : v.sameAsParty ? "Yes" : "No", v.recordsBefore, m.records];
                    }),
                  )
                }
              >
                Download as CSV
              </button>
            </section>
          )}
        </>
      )}
    </Container>
  );
}
