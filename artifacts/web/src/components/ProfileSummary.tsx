import * as React from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Container } from "@/components/shared";
import { CHECKS } from "@/pages/CrossChecks";
import { getRecordRoute } from "@/lib/routes";
import { ShareCardButton } from "@/components/ShareCard";

type Summary = {
  name: string;
  type: "person" | "organisation";
  registers: { source: string; count: number; first: string | null; last: string | null; inferred: number }[];
  linked: { organisations: number; people: number; appgs: number };
  roles: string[];
  latest: { recordId: number; title: string; date: string | null } | null;
  crossChecks: { id: string; count: number }[];
  secondJobs: number;
  sameName?: { name: string; slug: string; orgType: string | null; donations: number; donationTotal: number }[];
  own?: { orgType: string | null; donations: number; donationTotal: number };
};
const money = (n: number) => `£${Math.round(n).toLocaleString("en-GB")}`;

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
const year = (d: string | null) => d?.slice(0, 4) ?? null;
function span(a: string | null, b: string | null) {
  const x = year(a);
  const y = year(b);
  if (!x && !y) return "no dates given";
  if (x === y || !y) return `in ${x}`;
  return `${x} to ${y}`;
}
function day(d: string | null) {
  if (!d) return "";
  const dt = new Date(d);
  return Number.isNaN(dt.getTime()) ? d : dt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}
function listText(parts: string[]) {
  return parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

function useSummary(type: "person" | "organisation", slug: string) {
  return useQuery({
    queryKey: ["summary", type, slug],
    queryFn: async () => {
      const r = await fetch(`/api/summary/${type}/${encodeURIComponent(slug)}`);
      if (!r.ok) throw new Error("Could not load");
      return (await r.json()) as Summary;
    },
    staleTime: 5 * 60_000,
  });
}

function CrossCheckList({ type, s, total }: { type: "person" | "organisation"; s: Summary; total: number }) {
  if (s.crossChecks.length === 0)
    return total > 0 ? <p className="text-sm">{type === "person" ? "They do" : "It does"} not appear in any cross-check in our data.</p> : null;
  return (
    <div>
      <p className="font-bold">
        {type === "person" ? "They appear" : "It appears"} in {plural(s.crossChecks.length, "cross-check")}:
      </p>
      <ul className="list-disc pl-6 text-sm">
        {s.crossChecks.map((c) => {
          const check = CHECKS.find((x) => x.id === c.id);
          return (
            <li key={c.id}>
              <Link href={`/cross-checks/${c.id}`} className="link">
                {check?.title ?? c.id}
              </Link>{" "}
              ({plural(c.count, "entry", "entries")})
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** "Appears in N cross-checks", with links. Shown at the top of person and organisation pages, under the name and counts. */
export function CrossCheckLine({ type, slug }: { type: "person" | "organisation"; slug: string }) {
  const q = useSummary(type, slug);
  const s = q.data;
  if (!s) return null;
  const total = s.registers.reduce((n, r) => n + r.count, 0);
  if (s.crossChecks.length === 0 && total === 0) return null;
  return (
    <Container className="mb-4">
      <section aria-label="Cross-checks" className="border-l-4 border-[#1d70b8] bg-white p-3">
        <CrossCheckList type={type} s={s} total={total} />
      </section>
    </Container>
  );
}

function MaybeContainer({ bare, children }: { bare: boolean; children: React.ReactNode }) {
  return bare ? <>{children}</> : <Container className="mb-6">{children}</Container>;
}

/** "In short": the facts on this page in a few plain sentences. Shown at the top of person and organisation pages. */
export function ProfileSummary({ type, slug, bare = false }: { type: "person" | "organisation"; slug: string; bare?: boolean }) {
  const q = useSummary(type, slug);
  const s = q.data;
  if (!s) return null;
  const isDonor = s.own?.orgType === "Individual donor";
  const they = type === "person" || isDonor ? "them" : "it";
  const total = s.registers.reduce((n, r) => n + r.count, 0);
  const inferred = s.registers.reduce((n, r) => n + r.inferred, 0);
  const links = [
    s.linked.organisations ? plural(s.linked.organisations, type === "person" ? "organisation" : "other organisation") : null,
    s.linked.people ? plural(s.linked.people, "person", "people") : null,
    s.linked.appgs ? plural(s.linked.appgs, "all-party group") : null,
  ].filter(Boolean) as string[];

  const shareFacts = [
    s.roles.length ? `Listed by Parliament as: ${s.roles.join("; ")}` : null,
    total ? `${plural(total, "record")} from ${plural(s.registers.length, "official source")}${links.length ? `, linking ${they} to ${listText(links)}` : ""}` : null,
    ...s.crossChecks.map((c) => `In the cross-check "${CHECKS.find((x) => x.id === c.id)?.title ?? c.id}" (${plural(c.count, "entry", "entries")})`),
  ].filter(Boolean) as string[];
  return (
    <MaybeContainer bare={bare}>
      <section aria-labelledby={`in-short-${slug}`} className="border-2 border-[#0b0c0c] bg-white p-4 sm:p-5">
        <h2 id={`in-short-${slug}`} className="text-xl font-bold">
          In short
        </h2>
        <div className="mt-2 space-y-3 text-base leading-relaxed max-w-4xl">
          {s.roles.length > 0 && <p>Parliament lists {s.name} as: {s.roles.join("; ")}.</p>}
          {total === 0 ? (
            <p>We hold no records for {s.name} yet.</p>
          ) : (
            <>
              <p>
                {s.name} appears in {plural(total, "record")} from {plural(s.registers.length, "official source")}
                {links.length ? `, linking ${they} to ${listText(links)}` : ""}.
                {inferred > 0 && ` ${plural(inferred, "record")} ${inferred === 1 ? "is" : "are"} matched by name only, and marked as such.`}
              </p>
              <ul className="list-disc pl-6 text-sm">
                {s.registers.map((r) => (
                  <li key={r.source}>
                    {r.source}: {plural(r.count, "record")}, {span(r.first, r.last)}
                  </li>
                ))}
              </ul>
              {s.latest && (
                <p className="text-sm">
                  Most recent record:{" "}
                  <Link href={getRecordRoute(s.latest.recordId)} className="link">
                    {day(s.latest.date)}
                  </Link>{" "}
                  – {s.latest.title}
                </p>
              )}
            </>
          )}
          {bare && <CrossCheckList type={type} s={s} total={total} />}
          {(s.sameName?.length ?? 0) > 0 && (() => {
            const pages = s.sameName!;
            const personish = isDonor || pages.some((o) => o.orgType === "Individual donor");
            const n = pages.reduce((a, o) => a + o.donations, s.own?.donations ?? 0);
            const t = pages.reduce((a, o) => a + o.donationTotal, s.own?.donationTotal ?? 0);
            return (
              <div className="border-l-4 border-[#505a5f] pl-3 text-sm">
                <p className="font-bold">Possibly the same {personish ? "person" : "organisation"} (not merged)</p>
                <p>
                  {pages.length === 1 ? "Another page has" : `${pages.length} other pages have`} the same name, or the same name written differently
                  {personish ? " (for example with or without “Mr” or a middle name)" : ""}:
                </p>
                <ul className="list-disc pl-6">
                  {pages.map((o) => (
                    <li key={o.slug}>
                      <Link href={`/organisation/${o.slug}`} className="link">
                        {o.name}
                      </Link>
                      {o.orgType === "Individual donor" ? " (individual donor)" : ""}
                      {o.donations > 0 ? ` – ${o.donations.toLocaleString("en-GB")} ${o.donations === 1 ? "donation" : "donations"}, ${money(o.donationTotal)}` : ""}
                    </li>
                  ))}
                </ul>
                {n > (s.own?.donations ?? 0) && (
                  <p>
                    Together with this page: {n.toLocaleString("en-GB")} {n === 1 ? "donation" : "donations"}, {money(t)}. This total only holds if they are the same.
                  </p>
                )}
                <p>
                  {personish
                    ? "Entries with exactly the same name and donor type are combined into one page (inferred). These names or types differ slightly, so the records are kept apart. Check each page."
                    : "The registers do not say whether they are the same body, so the records are kept apart. Check each page."}
                </p>
              </div>
            );
          })()}
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <Link href={`/trail/${type}/${slug}`} className="link font-bold">
              Follow the money trail and timeline
            </Link>
            {s.secondJobs > 0 && (
              <Link href={`/second-jobs#${slug}`} className="link font-bold">
                Second jobs declared ({s.secondJobs} {s.secondJobs === 1 ? "payment" : "payments"})
              </Link>
            )}
            <ShareCardButton title={s.name} facts={shareFacts} fileName={`summary-${slug}`} />
          </div>
          <p className="text-xs text-[#505a5f]">Facts counted from the records on this page. Not a judgement, score or suggestion of wrongdoing.</p>
        </div>
      </section>
    </MaybeContainer>
  );
}
