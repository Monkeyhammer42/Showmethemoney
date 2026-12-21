import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Container, PageIntro } from "@/components/shared";
import { formatDate, formatDateTime } from "@/lib/format";

type Source = { name: string; holds: string; records: number; earliest: string | null; latest: string | null; futureDated: number; lastUpdated: string | null; url: string | null };
type Coverage = {
  sources: Source[];
  pages: { people: number; organisations: number; individualDonors: number; appgs: number };
  notIncluded: { name: string; why: string }[];
};

const n = (x: number) => x.toLocaleString("en-GB");

export default function CoveragePage() {
  const q = useQuery<Coverage>({
    queryKey: ["coverage"],
    queryFn: async () => {
      const r = await fetch("/api/coverage");
      if (!r.ok) throw new Error("Could not load coverage");
      return r.json();
    },
  });

  return (
    <Container className="py-10 max-w-5xl">
      <PageIntro title="What's covered" description="Each source this site holds, the dates its records cover, how many there are, and when it was last updated. Then what is not included yet." />

      {q.isLoading && <p>Loading…</p>}
      {q.isError && <p role="alert">The coverage list could not be loaded. Try again later.</p>}

      {q.data && (
        <>
          <p className="mb-2 text-xs text-[#505a5f] md:hidden">Dates are the dates the sources give for each record, not when this site fetched them.</p>
          <ul className="win mb-6 space-y-4 p-4 md:hidden" aria-label="Sources held">
            {q.data.sources.map((s) => (
              <li key={s.name} className="border-b border-[#b1b4b6] pb-3 last:border-0 last:pb-0">
                {s.url ? (
                  <a href={s.url} className="link font-bold" target="_blank" rel="noreferrer">
                    {s.name}
                  </a>
                ) : (
                  <span className="font-bold">{s.name}</span>
                )}
                <span className="block text-sm text-[#505a5f]">{s.holds}</span>
                <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-sm">
                  <dt>Records</dt>
                  <dd className="tabular-nums">{n(s.records)}</dd>
                  <dt>Dates</dt>
                  <dd>
                    {s.earliest && s.latest ? `${formatDate(s.earliest)} to ${formatDate(s.latest)}` : "No dates given"}
                    {s.futureDated > 0 && (
                      <span className="block text-xs text-[#505a5f]">
                        Plus {n(s.futureDated)} {s.futureDated === 1 ? "record" : "records"} the source dates after today, as written there
                      </span>
                    )}
                  </dd>
                  <dt>Last updated</dt>
                  <dd>{s.lastUpdated ? formatDateTime(s.lastUpdated) : "Not recorded"}</dd>
                </dl>
              </li>
            ))}
          </ul>
          <div className="win mb-6 hidden overflow-x-auto p-4 md:block" tabIndex={0} role="region" aria-label="Sources held">
            <table className="w-full text-left text-sm">
              <caption className="mb-2 text-left font-bold">Sources held</caption>
              <thead>
                <tr>
                  <th scope="col" className="pr-4">
                    Source
                  </th>
                  <th scope="col" className="pr-4 text-right">
                    Records
                  </th>
                  <th scope="col" className="pr-4">
                    Earliest record
                  </th>
                  <th scope="col" className="pr-4">
                    Latest record
                  </th>
                  <th scope="col">Last updated</th>
                </tr>
              </thead>
              <tbody>
                {q.data.sources.map((s) => (
                  <tr key={s.name} className="border-t border-[#b1b4b6] align-top">
                    <th scope="row" className="py-2 pr-4 font-normal">
                      {s.url ? (
                        <a href={s.url} className="link font-bold" target="_blank" rel="noreferrer">
                          {s.name}
                        </a>
                      ) : (
                        <span className="font-bold">{s.name}</span>
                      )}
                      <span className="block text-[#505a5f]">{s.holds}</span>
                    </th>
                    <td className="py-2 pr-4 text-right tabular-nums">{n(s.records)}</td>
                    <td className="py-2 pr-4 whitespace-nowrap">{s.earliest ? formatDate(s.earliest) : "No dates given"}</td>
                    <td className="py-2 pr-4">
                      <span className="whitespace-nowrap">{s.latest ? formatDate(s.latest) : "No dates given"}</span>
                      {s.futureDated > 0 && (
                        <span className="block text-xs text-[#505a5f]">
                          Plus {n(s.futureDated)} {s.futureDated === 1 ? "record" : "records"} the source dates after today, as written there
                        </span>
                      )}
                    </td>
                    <td className="py-2 whitespace-nowrap">{s.lastUpdated ? formatDateTime(s.lastUpdated) : "Not recorded"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-[#505a5f]">
              Dates are the dates the sources give for each record (for example when a donation was accepted or an interest registered), not when this site fetched them.
            </p>
          </div>

          <div className="win mb-6 p-4 text-sm">
            <h2 className="mb-2 font-bold">Pages</h2>
            <ul className="list-disc pl-5">
              <li>{n(q.data.pages.people)} people (MPs, peers, members of the devolved parliaments and others named in the registers)</li>
              <li>
                {n(q.data.pages.organisations)} organisation pages, of which {n(q.data.pages.individualDonors)} are individual donors (people the Electoral Commission lists as
                giving money; search shows them under People)
              </li>
              <li>{n(q.data.pages.appgs)} All-Party Parliamentary Groups</li>
            </ul>
            <p className="mt-2">
              Pages for the same person or body are combined where official records agree. <Link href="/duplicate-checks" className="link">See the duplicate checks</Link>.
            </p>
          </div>

          <div className="win mb-6 p-4 text-sm">
            <h2 className="mb-2 font-bold">Not included yet</h2>
            <ul className="space-y-2">
              {q.data.notIncluded.map((x) => (
                <li key={x.name}>
                  <span className="font-bold">{x.name}.</span> {x.why}
                </li>
              ))}
            </ul>
          </div>
        </>
      )}

      <div className="mt-8 grid gap-3 md:grid-cols-2">
        <div className="border-l-4 border-[#1d70b8] bg-[#f3f2f1] p-3 text-sm">
          <p className="font-bold">Why this is worth knowing</p>
          <p>
            If something is not found here, it may be because the source is not held, or because the dates held do not reach that far. This page shows which, so a
            missing result is not taken to mean that nothing happened.
          </p>
        </div>
        <div className="border-l-4 border-[#b58800] bg-[#fff7e0] p-3 text-sm">
          <p className="font-bold">What this cannot tell you</p>
          <p>
            Record counts are what this site holds, not everything the source has ever published. A source can leave out or later change entries, and some
            sources are only fetched for people or companies already on this site. Check the source itself for the full picture. See the{" "}
            <Link href="/methodology" className="link">
              methodology
            </Link>
            .
          </p>
        </div>
      </div>
    </Container>
  );
}
