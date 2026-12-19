import { shortDate } from "@/lib/format";
import * as React from "react";
import { Link, useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Download, Loader2 } from "lucide-react";
import { Container, PageIntro } from "@/components/shared";
import { downloadCsv, formatAmount } from "@/lib/connections";
import { getOrganisationRoute, getPersonRoute, getRecordRoute, getAppgRoute } from "@/lib/routes";
import { SwimLegend, SwimlaneTimeline, SWIM_KINDS, type SwimKind, type SwimSpan } from "@/components/SwimlaneTimeline";
import { ShareCardButton } from "@/components/ShareCard";

type Ref = { type: "person" | "organisation" | "appg"; id: number; name: string; slug: string };
type Tally = { ref: Ref; count: number; total: number; first: string | null; last: string | null; roles?: string[] };
type Ev = { recordId: number; date: string | null; kind: SwimKind; lane: string; title: string; amount: number | null; other: Ref | null; inferred: boolean; context?: boolean; archived?: boolean };
type Group = { kind: "parent" | "director" | "psc"; key: string; name: string; people: string[]; verified: boolean; parentOrg: { name: string; slug: string } | null; companies: { org: { id: number; name: string; slug: string } }[] };
type Trail = {
  focus: Ref;
  lanes: { key: string; ref: Ref; relation: string }[];
  laneNote: string | null;
  events: Ev[];
  spans?: SwimSpan[];
  steps: { title: string; items: Tally[]; note?: string }[];
  ownership: Group[];
};

const route = (r: Ref) => (r.type === "person" ? getPersonRoute(r.slug) : r.type === "appg" ? getAppgRoute(r.slug) : getOrganisationRoute(r.slug));
const year = (d: string | null) => d?.slice(0, 4) ?? null;
const span = (a: string | null, b: string | null) => (!a && !b ? "no dates given" : year(a) === year(b) ? `in ${year(a)}` : `${year(a)} to ${year(b)}`);
function day(d: string | null) {
  if (!d) return "No date given";
  const x = new Date(d);
  return Number.isNaN(x.getTime()) ? d : shortDate(x);
}
const KIND_LABEL = Object.fromEntries(SWIM_KINDS.map((k) => [k.kind, k.label])) as Record<SwimKind, string>;

export function TrailPage() {
  const { type, slug } = useParams<{ type: string; slug: string }>();
  const q = useQuery({
    queryKey: ["trail", type, slug],
    queryFn: async () => {
      const r = await fetch(`/api/trail/${type}/${encodeURIComponent(slug)}`);
      if (!r.ok) throw new Error(r.status === 404 ? "Not found" : "Could not load");
      return (await r.json()).data as Trail;
    },
    staleTime: 5 * 60_000,
  });
  const t = q.data;
  const laneName = React.useMemo(() => new Map((t?.lanes ?? []).map((l) => [l.key, l.ref.name])), [t]);

  if (q.isLoading)
    return (
      <Container className="py-10">
        <p className="flex items-center gap-2 text-sm" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading the trail…
        </p>
      </Container>
    );
  if (!t)
    return (
      <Container className="py-10">
        <PageIntro title="Trail not found" />
        <p role="alert">We could not find that name.</p>
      </Container>
    );

  const facts = t.steps
    .filter((s) => s.items.length)
    .slice(0, 4)
    .map((s) => `${s.title}: ${s.items.slice(0, 3).map((i) => i.ref.name).join(", ")}${s.items.length > 3 ? ` and ${s.items.length - 3} more` : ""}`);
  const csvRows = [...t.events].sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));

  return (
    <Container className="py-10">
      <p className="mb-4 text-sm">
        <Link href={route(t.focus)} className="link">
          Back to {t.focus.name}
        </Link>
      </p>
      <PageIntro
        title={`Money trail: ${t.focus.name}`}
        description={
          t.focus.type === "organisation"
            ? "Where its donations went, who awarded it contracts, which ministers recorded contact with it, and the same for companies Companies House lists under the same owner or director. Every step is a record you can open."
            : "The organisations in their records, what else those organisations gave and won, and any contact recorded as a minister. Every step is a record you can open."
        }
      />
      <div className="mb-6 max-w-3xl border-l-4 border-[#b58800] bg-[#fff7d6] p-4 text-sm leading-relaxed">
        A trail lines up records that share a name. It shows what happened and when, not why. It does not suggest that one record caused another, or any
        wrongdoing. Records matched by name only are marked.
      </div>
      <div className="mb-8">
        <ShareCardButton title={`Money trail: ${t.focus.name}`} facts={facts} fileName={`trail-${t.focus.slug}`} />
      </div>

      <section aria-labelledby="steps" className="mb-10">
        <h2 id="steps" className="mb-3 text-2xl font-serif font-bold">
          The trail, step by step
        </h2>
        {t.ownership.length > 0 && (
          <div className="mb-4 border border-[#b1b4b6] bg-white p-4">
            <h3 className="font-bold">Companies House lists under the same owner, controller or director</h3>
            <ul className="mt-2 space-y-2 text-sm">
              {t.ownership.map((g) => (
                <li key={`${g.kind}|${g.key}`}>
                  <span className="font-bold">
                    {g.kind === "parent" ? `Parent company ${g.name}` : g.kind === "director" ? `Director${g.people.length > 1 ? "s" : ""} ${g.people.join("; ")}` : `Person with significant control ${g.name}`}
                  </span>
                  {!g.verified && " (matched by name and birth month and year)"}:{" "}
                  {g.companies.map((c, i) => (
                    <React.Fragment key={c.org.id}>
                      {i > 0 && ", "}
                      <Link href={getOrganisationRoute(c.org.slug)} className="link">
                        {c.org.name}
                      </Link>
                    </React.Fragment>
                  ))}
                </li>
              ))}
            </ul>
          </div>
        )}
        <ol className="grid gap-4 md:grid-cols-2">
          {t.steps.map((s, i) => (
            <li key={s.title} className="border border-[#b1b4b6] bg-white p-4 min-w-0">
              <h3 className="font-bold">
                <span className="mr-2 inline-flex h-6 w-6 items-center justify-center bg-[#1d70b8] text-sm text-white" aria-hidden="true">
                  {i + 1}
                </span>
                {s.title}
              </h3>
              {s.note && <p className="mt-2 text-sm">{s.note}</p>}
              <ul className="mt-2 space-y-1 text-sm">
                {s.items.slice(0, 25).map((x) => (
                  <li key={`${x.ref.type}:${x.ref.id}`}>
                    <Link href={route(x.ref)} className="link">
                      {x.ref.name}
                    </Link>
                    : {x.count} {x.count === 1 ? "record" : "records"}
                    {x.total ? `, ${formatAmount(x.total)} stated` : ""}, {span(x.first, x.last)}
                    {x.roles?.length ? <span className="text-[#3f474b]"> – listed as {x.roles.join("; ")}</span> : null}
                  </li>
                ))}
              </ul>
              {s.items.length > 25 && <p className="mt-1 text-xs">And {s.items.length - 25} more in the spreadsheet download.</p>}
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="timeline" className="mb-10">
        <h2 id="timeline" className="mb-2 text-2xl font-serif font-bold">
          Timeline
        </h2>
        <div className="mb-3">
          <SwimLegend kinds={[...new Set(t.events.map((e) => e.kind))]} outlined={t.events.some((e) => e.context)} />
        </div>
        <SwimlaneTimeline
          caption={`Records on the trail of ${t.focus.name}, one row per name`}
          lanes={t.lanes.map((l) => ({ key: l.key, label: l.ref.name, sublabel: l.relation, href: route(l.ref) }))}
          events={t.events.map((e) => ({ ...e, otherName: e.other?.name }))}
          spans={t.spans}
          yearBars
        />
        {t.laneNote && <p className="mt-2 text-sm">{t.laneNote}</p>}
      </section>

      <section aria-labelledby="all">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 id="all" className="text-2xl font-serif font-bold">
            Every record on the trail, in date order
          </h2>
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                `trail-${t.focus.slug}.csv`,
                ["Date", "Name", "Kind", "Record", "Other side", "Amount stated", "Matched by name only", "Link"],
                csvRows.map((e) => [e.date, laneName.get(e.lane) ?? "", KIND_LABEL[e.kind], e.title, e.other?.name ?? "", e.amount, e.inferred ? "Yes" : "No", e.archived ? "Older register entry (mySociety all-time register)" : `${location.origin}${getRecordRoute(e.recordId)}`]),
              )
            }
            className="inline-flex items-center gap-2 border border-[#0b0c0c] bg-white px-3 py-2 text-sm font-bold hover:bg-[#f3f2f1]"
          >
            <Download className="h-4 w-4" aria-hidden="true" /> Download as a spreadsheet (CSV)
          </button>
        </div>
        <ul className="divide-y divide-[#b1b4b6] border border-[#b1b4b6] bg-white">
          {csvRows.slice(-300).reverse().map((e, i) => (
            <li key={i} className="p-3 text-sm leading-relaxed">
              {e.archived ? (
                <strong>{day(e.date)}</strong>
              ) : (
                <Link href={getRecordRoute(e.recordId)} className="link font-bold">
                  {day(e.date)}
                </Link>
              )}{" "}
              – <span className="text-[#3f474b]">{laneName.get(e.lane)}:</span> {e.title}
              {e.amount ? ` (${formatAmount(e.amount)})` : ""}
              {e.inferred && <span className="ml-2 border border-[#b58800] bg-[#fff7d6] px-1 text-xs font-bold">{e.archived ? "Organisation matched by name only" : "Matched by name only"}</span>}
            </li>
          ))}
        </ul>
        {csvRows.length > 300 && <p className="mt-2 text-sm">Showing the latest 300 of {csvRows.length}. The spreadsheet has them all.</p>}
      </section>
    </Container>
  );
}
