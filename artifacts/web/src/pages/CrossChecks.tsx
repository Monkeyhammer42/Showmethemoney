import { shortDate } from "@/lib/format";
import * as React from "react";
import { Link, useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Download, Loader2 } from "lucide-react";
import { Container, PageIntro } from "@/components/shared";
import { downloadCsv, formatAmount } from "@/lib/connections";
import { getOrganisationRoute, getPersonRoute, getRecordRoute } from "@/lib/routes";

/* ---------- what each check is, and why it is worth knowing ---------- */

type Check = { id: string; title: string; what: string; why: string; limits: string; sources: string };

export const CHECKS: Check[] = [
  {
    id: "late-registrations",
    title: "MPs' interests registered after the 28-day deadline",
    what: "Gifts over £300 and donations over £1,500 that an MP put on the Commons register more than 28 days after the date they gave for receiving or accepting them.",
    why: "The House of Commons Code of Conduct says MPs must register these within 28 days. The register is how the public sees who gives what to MPs, so the time it takes to appear is part of what the public can see.",
    limits: "We work out the gap from the dates in the register entry. An entry may have been corrected, updated or explained in a way the dates do not show. The Parliamentary Commissioner for Standards decides whether a rule was broken, not this site.",
    sources: "Register of Members' Financial Interests (interests-api.parliament.uk)",
  },
  {
    id: "aggregated-donations",
    title: "Donations reported because smaller ones added up",
    what: "Donations the Electoral Commission marks as reported by aggregation: each one was under the reporting limit, but together they passed it in the same year.",
    why: "Donations under the limit are not published. These records show giving that would otherwise not be visible, so it helps to see them grouped by giver, receiver and year.",
    limits: "This is how the law expects small donations to be reported. It says nothing about why they were given in that way.",
    sources: "Electoral Commission donations register (IsAggregation field)",
  },
  {
    id: "donors-suppliers",
    title: "Donors that also hold government contracts",
    what: "Organisations that appear both as a donor (to a party, an MP or another group) and as a supplier on a public contract.",
    why: "Who funds politics and who is paid with public money are both matters of public record. Putting them side by side saves anyone checking them one by one.",
    limits: "Organisations are matched by the page they are linked to on this site. Some matches come from names only and are marked as inferred. A contract and a donation appearing together does not mean one is linked to the other.",
    sources: "Electoral Commission, Register of Members' Financial Interests, Contracts Finder",
  },
  {
    id: "meetings-contracts",
    title: "Organisations that met a department and also hold its contracts",
    what: "For each department: organisations listed in its ministers' meeting releases that also appear as a supplier on a contract the same department awarded, with the dates of each.",
    why: "Departments publish who their ministers meet so the public can see who has access. Seeing those meetings next to the department's contracts gives a fuller picture of one organisation's dealings with one department.",
    limits: "Meeting releases often give only a written name; where we link it to an organisation by name, the row is marked as a name match. Dates are shown so readers can see the order of events for themselves.",
    sources: "GOV.UK ministers' transparency releases, Contracts Finder",
  },
  {
    id: "gifts-meetings",
    title: "Ministers' gifts and hospitality from organisations that also met the department",
    what: "For each department: organisations that gave its ministers gifts or hospitality and were also listed in the same department's meeting releases.",
    why: "Both lists are published so the public can see who has contact with ministers. This puts the two side by side for each organisation.",
    limits: "Matching is by organisation page or by written name (marked). Journalists and media bodies appear often because they host and meet ministers as part of their work.",
    sources: "GOV.UK ministers' transparency releases",
  },
  {
    id: "revolving-door",
    title: "Former ministers' new roles and earlier records with the same organisation",
    what: "Business appointment advice published by ACOBA, shown next to any earlier meetings, gifts or hospitality the same person recorded with the same organisation while a minister, and any contracts that organisation holds.",
    why: "ACOBA advice exists because the public has an interest in what former ministers and officials go on to do. Earlier dealings with the same organisation are part of that public record.",
    limits: "Only appointments with at least one matching record are listed. Employers are often matched by name (marked). ACOBA's own letter sets out its advice and any conditions; read it from the record.",
    sources: "ACOBA advice letters (GOV.UK), GOV.UK ministers' transparency releases, Contracts Finder",
  },
  {
    id: "release-gaps",
    title: "Quarters with no ministers' meetings in our data",
    what: "For each department, how many ministers' meetings we hold for each of the last eight quarters. A zero means none in our data for that quarter.",
    why: "Departments are expected to publish these releases every quarter. A gap here may show a release that is late, missing, or one we have not been able to read.",
    limits: "A zero is about our data, not a finding that the department failed to publish. Releases come out some months after the quarter ends, so recent quarters are often empty.",
    sources: "GOV.UK ministers' transparency releases",
  },
  {
    id: "interests-speeches",
    title: "MPs' declared interests and what they said in debates",
    what: "Organisations an MP has a declared record with (an interest, donation or trip), and the times that organisation's name appears in the MP's own spoken words in the Commons, from Hansard.",
    why: "MPs are expected to declare a relevant interest when they speak on a matter it touches. Seeing the register and the debate record side by side lets anyone read both for themselves.",
    limits: "We only check that the organisation's name appears in the words. It may refer to something else with the same name, and the MP may have declared the interest when speaking. Votes are not included, because votes do not name organisations and linking them would mean guessing.",
    sources: "Register of Members' Financial Interests, Electoral Commission, Hansard (hansard-api.parliament.uk)",
  },
  {
    id: "same-owner",
    title: "Companies with the same owner, controller or director",
    what: "Companies on this site that Companies House lists under the same parent company, the same person with significant control, or the same director, with what each company gave in donations and won in contracts.",
    why: "Donations and contracts are recorded company by company. When several companies share an owner or director, seeing them together shows the full picture of one group's giving and public contracts.",
    limits: "A parent company and a shared director are Companies House's own links. A shared person with significant control is matched by name and month and year of birth, because Companies House gives them no ID across companies, so those groups are marked. Company secretaries are left out, because secretarial firms serve thousands of unrelated companies. Owning or directing a company does not mean a person decided its donations.",
    sources: "Companies House (people with significant control and officers), Electoral Commission, Register of Members' Financial Interests, Contracts Finder",
  },
];

/* ---------- shared bits ---------- */

type Ref = { id: number; name: string; slug: string };
type DItem = {
  recordId: number;
  kind: string;
  date: string | null;
  minister: { name: string; slug: string } | null;
  organisation: Ref | null;
  otherText: string | null;
  detail: string | null;
  amount: number | null;
  department?: string;
};

function day(d: string | null) {
  if (!d) return "No date given";
  const dt = new Date(d);
  return Number.isNaN(dt.getTime()) ? d : shortDate(dt);
}
const money = (n: number | null | undefined) => (n ? formatAmount(n) : "");

/* ---------- last update, "new" and how each match was made ---------- */

type Update = {
  last: { step: string; startedAt: string; finishedAt: string } | null;
  newRecordIds: number[];
  olderAddedCount?: number;
  tracksNew: boolean;
  orgBasis: Record<number, "company" | "ec" | "name">;
};
const STEP_WORDS: Record<string, string> = {
  "electoral-commission": "Electoral Commission donations",
  rmfi: "MPs' register of interests",
  contracts: "Contracts Finder",
  "ministers-transparency": "ministers' meetings, gifts and hospitality",
  "business-appointments": "ACOBA business appointment letters",
  "parliament-speeches": "Hansard",
  "companies-house": "Companies House",
};
type Ctx = { update: Update | null; newIds: Set<number>; since: string | null; onlyNew: boolean; setOnlyNew: (v: boolean) => void };
const UpdateCtx = React.createContext<Ctx>({ update: null, newIds: new Set(), since: null, onlyNew: false, setOnlyNew: () => {} });
const useUpdate = () => React.useContext(UpdateCtx);
/** True when any of these records was first added in the last update. */
function useIsNew() {
  const { newIds } = useUpdate();
  return (ids: (number | undefined)[]) => ids.some((i) => i != null && newIds.has(i));
}
/** How an organisation is matched to its page, from the identifiers stored for it. */
function useBasis() {
  const { update } = useUpdate();
  return (orgId: number | null | undefined): Basis => (orgId != null ? (update?.orgBasis[orgId] ?? "name") : "name");
}

type Basis = "company" | "ec" | "member" | "officer" | "name";
const BASIS_TEXT: Record<Exclude<Basis, "name">, string> = {
  company: "Matched by company number",
  ec: "Matched by Electoral Commission ID",
  member: "Matched by Parliament member number",
  officer: "Matched by Companies House officer ID",
};

/** How a match was made. Official IDs get a plain outline; name-only matches a dashed one. Neutral wording either way. */
function MatchTag({ basis, label, what }: { basis: Basis; label?: string; what?: string }) {
  const text = (what ? `${what}: ` : "") + (label ?? (basis === "name" ? "matched by name only" : BASIS_TEXT[basis].replace(/^M/, what ? "m" : "M")));
  const shown = what ? text : text.charAt(0).toUpperCase() + text.slice(1);
  return basis === "name" ? (
    <span className="ml-2 inline-block border border-dashed border-[#6f4d00] bg-[#fff7e0] px-1.5 py-0.5 text-xs font-bold text-[#6f4d00]">{shown}</span>
  ) : (
    <span className="ml-2 inline-block border border-[#505a5f] bg-white px-1.5 py-0.5 text-xs font-bold text-[#0b0c0c]">{shown}</span>
  );
}
function Inferred({ label = "Matched by name only" }: { label?: string }) {
  return <MatchTag basis="name" label={label} />;
}
function NewTag() {
  return <span className="ml-2 inline-block bg-[#1d70b8] px-1.5 py-0.5 text-xs font-bold text-white">New</span>;
}
const dayTime = (d: string) => shortDate(new Date(d));

/** "Last data update: date. N matches below include records first added then." with a filter. */
function NewBar({ n }: { n: number }) {
  const { update, onlyNew, setOnlyNew } = useUpdate();
  if (!update) return null;
  if (!update.last)
    return <p className="mb-4 border-l-4 border-[#505a5f] bg-white p-3 text-sm">No finished data update is recorded for the registers this check uses yet.</p>;
  return (
    <section aria-labelledby="new-since" className="mb-4 border-l-4 border-[#1d70b8] bg-white p-3 text-sm">
      <h2 id="new-since" className="font-bold">
        New since last update
      </h2>
      <p className="mt-1">
        Last data update: {dayTime(update.last.finishedAt)} ({STEP_WORDS[update.last.step] ?? update.last.step}).{" "}
        {update.tracksNew
          ? n === 0
            ? "No matches below include records first added in that update."
            : `${n} ${n === 1 ? "match below includes" : "matches below include"} records first added in that update, marked “New”.`
          : "This check is worked out from the whole register each time, so it does not mark which matches are new."}
      </p>
      {update.tracksNew && (
        <p className="mt-1">
          “New” means a record whose source ID was first seen in that update, from a source loaded before, and dated in the 6 months before it.
          {(update.olderAddedCount ?? 0) > 0
            ? ` That update also brought in ${update.olderAddedCount!.toLocaleString("en-GB")} ${update.olderAddedCount === 1 ? "record" : "records"} behind these matches for the first time that ${update.olderAddedCount === 1 ? "is" : "are"} older, undated, or from a source loaded for the first time; ${update.olderAddedCount === 1 ? "it is" : "they are"} not marked “New”.`
            : ""}
        </p>
      )}
      {update.tracksNew && n > 0 && (
        <label className="mt-2 flex items-center gap-2">
          <input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} />
          Show only matches new in that update
        </label>
      )}
    </section>
  );
}

/* ---------- small date chart: when each kind of record falls, on one shared line of years ---------- */

type DateRow = { label: string; kind: "money" | "contract" | "contact" | "gift" | "advice"; dates: (string | null)[] };
const DOT: Record<DateRow["kind"], string> = { money: "#257de0", contract: "#f47230", contact: "#00b894", gift: "#ee7fac", advice: "#0b0c0c" };

/** One row per kind of record, a mark per dated record, all on the same years. Facts only: it shows order in time, not cause. */
function MiniDates({ rows, caption }: { rows: DateRow[]; caption: string }) {
  const wrap = React.useRef<HTMLDivElement>(null);
  const [W, setW] = React.useState(640);
  React.useEffect(() => {
    if (!wrap.current) return;
    const ro = new ResizeObserver((e) => setW(Math.max(240, Math.floor(e[0].contentRect.width))));
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);
  const clean = rows.map((r) => ({ ...r, ds: r.dates.filter((d): d is string => !!d && !Number.isNaN(Date.parse(d))) })).filter((r) => r.ds.length);
  if (clean.length < 2) return <div ref={wrap} className="min-w-0" />;
  const all = clean.flatMap((r) => r.ds.map((d) => Date.parse(d)));
  const y0 = new Date(Math.min(...all)).getUTCFullYear();
  const y1 = new Date(Math.max(...all)).getUTCFullYear() + 1;
  const a = Date.UTC(y0, 0, 1);
  const b = Date.UTC(y1, 0, 1);
  const labelW = W < 480 ? 92 : 130;
  const rowH = 22;
  const H = clean.length * rowH + 22;
  const x = (d: string) => labelW + ((Date.parse(d) - a) / (b - a)) * (W - labelW - 10);
  const step = Math.max(1, Math.ceil((y1 - y0) / Math.max(2, Math.floor((W - labelW) / 56))));
  const ticks: number[] = [];
  for (let y = y0; y <= y1; y += step) ticks.push(y);
  const desc = clean.map((r) => `${r.label}: ${r.ds.length} dated, ${r.ds.slice().sort()[0]?.slice(0, 4)} to ${r.ds.slice().sort().slice(-1)[0]?.slice(0, 4)}`).join("; ");
  return (
    <figure className="mt-3 min-w-0" ref={wrap}>
      <svg width={W} height={H} className="block" role="img" aria-label={`${caption}. ${desc}.`}>
        {ticks.map((y) => {
          const tx = labelW + ((Date.UTC(y, 0, 1) - a) / (b - a)) * (W - labelW - 10);
          return (
            <g key={y}>
              <line x1={tx} x2={tx} y1={0} y2={H - 18} stroke="#e3e3e0" />
              <text x={tx} y={H - 4} fontSize="11" textAnchor="middle" fill="#505a5f">
                {y}
              </text>
            </g>
          );
        })}
        {clean.map((r, i) => {
          const cy = i * rowH + rowH / 2 + 2;
          return (
            <g key={r.label}>
              <text x={0} y={cy + 4} fontSize="12" fill="#0b0c0c">
                {r.label.length > (W < 480 ? 13 : 19) ? r.label.slice(0, W < 480 ? 12 : 18) + "…" : r.label}
              </text>
              <line x1={labelW} x2={W - 10} y1={cy} y2={cy} stroke="#b1b4b6" />
              {r.ds.map((d, k) =>
                r.kind === "contract" ? (
                  <rect key={k} x={x(d) - 5} y={cy - 5} width={10} height={10} fill={DOT[r.kind]} stroke="#fff" strokeWidth={1.5} />
                ) : r.kind === "advice" ? (
                  <path key={k} d={`M${x(d)},${cy - 7} L${x(d) + 7},${cy} L${x(d)},${cy + 7} L${x(d) - 7},${cy} z`} fill={DOT[r.kind]} stroke="#fff" strokeWidth={1.5} />
                ) : r.kind === "contact" ? (
                  <path key={k} d={`M${x(d)},${cy - 7} L${x(d) + 6},${cy + 5} L${x(d) - 6},${cy + 5} z`} fill={DOT[r.kind]} stroke="#fff" strokeWidth={1.5} />
                ) : (
                  <circle key={k} cx={x(d)} cy={cy} r={5.5} fill={DOT[r.kind]} stroke="#fff" strokeWidth={1.5} />
                ),
              )}
            </g>
          );
        })}
      </svg>
      <figcaption className="text-xs text-[#505a5f]">{caption}. Each mark is one dated record; the order in time does not show that one led to another.</figcaption>
    </figure>
  );
}

function OrgName({ org, text }: { org: Ref | null; text?: string | null }) {
  return org ? (
    <Link href={getOrganisationRoute(org.slug)} className="link font-bold break-words">
      {org.name}
    </Link>
  ) : (
    <span className="font-bold break-words">{text ?? "Not named"}</span>
  );
}

function RecordLine({ i, showMinister = true }: { i: DItem; showMinister?: boolean }) {
  return (
    <li className="text-sm leading-relaxed">
      <Link href={getRecordRoute(i.recordId)} className="link">
        {day(i.date)}
      </Link>
      {" – "}
      {i.kind === "meeting" ? "meeting" : i.kind}
      {i.department ? ` (${i.department})` : ""}
      {showMinister && i.minister ? (
        <>
          {" with "}
          <Link href={getPersonRoute(i.minister.slug)} className="link">
            {i.minister.name}
          </Link>
        </>
      ) : null}
      {i.detail ? `: ${i.detail}` : ""}
      {i.amount ? ` (${formatAmount(i.amount)})` : ""}
    </li>
  );
}

function Box({ children }: { children: React.ReactNode }) {
  return <li className="border border-[#b1b4b6] bg-white p-4 min-w-0">{children}</li>;
}

function Empty() {
  return <p className="border border-[#b1b4b6] bg-white p-4 text-sm">No matches in our data yet. This can change as more records are imported.</p>;
}

function CsvButton({ name, rows }: { name: string; rows: Record<string, unknown>[] }) {
  if (!rows.length) return null;
  return (
    <button type="button" onClick={() => {
        const header = Object.keys(rows[0]);
        downloadCsv(`${name}.csv`, header, rows.map((r) => header.map((h) => (r[h] == null ? null : (r[h] as string | number)))));
      }} className="inline-flex items-center gap-2 border border-[#0b0c0c] bg-white px-3 py-2 text-sm font-bold hover:bg-[#f3f2f1]">
      <Download className="h-4 w-4" aria-hidden="true" /> Download as a spreadsheet (CSV)
    </button>
  );
}

function Filter({ value, onChange }: { value: string; onChange: (s: string) => void }) {
  return (
    <label className="block max-w-md text-sm font-bold">
      Filter by name
      <input value={value} onChange={(e) => onChange(e.target.value)} className="mt-1 block w-full border-2 border-[#0b0c0c] px-2 py-1.5 font-normal" />
    </label>
  );
}
const has = (q: string, ...xs: (string | null | undefined)[]) => !q || xs.some((x) => x?.toLowerCase().includes(q.toLowerCase()));

/* ---------- index page ---------- */

export function CrossChecksIndex() {
  return (
    <Container className="py-10">
      <PageIntro
        title="Cross-checks"
        description="Published records from different official registers, put side by side so you can see where they meet. Each check says what it shows, why it is worth knowing, and what it cannot tell you."
      />
      <div className="mb-6 border-l-4 border-[#1d70b8] bg-[#f3f2f1] p-4 text-sm leading-relaxed max-w-3xl">
        These checks only line up facts and dates from the records. They do not suggest wrongdoing, cause or motive, and they do not score or rank anyone. Every row links to the
        original record. Rows matched by name only are marked.
      </div>
      <ul className="grid gap-4 md:grid-cols-2">
        {CHECKS.map((c) => (
          <Box key={c.id}>
            <h2 className="text-lg font-bold">
              <Link href={`/cross-checks/${c.id}`} className="link">
                {c.title}
              </Link>
            </h2>
            <p className="mt-2 text-sm">{c.what}</p>
            <p className="mt-2 text-sm">
              <span className="font-bold">Why this is worth knowing: </span>
              {c.why}
            </p>
          </Box>
        ))}
      </ul>
    </Container>
  );
}

/* ---------- one check ---------- */

export function CrossCheckPage() {
  const { id } = useParams<{ id: string }>();
  const check = CHECKS.find((c) => c.id === id);
  const q = useQuery({
    queryKey: ["cross-check", id],
    queryFn: async () => {
      const r = await fetch(`/api/cross-checks/${id}`);
      if (!r.ok) throw new Error("Could not load this check");
      const j = await r.json();
      return { data: j.data as any, update: (j.update ?? null) as Update | null };
    },
    enabled: !!check,
    staleTime: 5 * 60_000,
  });
  const [onlyNew, setOnlyNew] = React.useState(false);
  const ctx = React.useMemo<Ctx>(
    () => ({ update: q.data?.update ?? null, newIds: new Set(q.data?.update?.newRecordIds ?? []), since: q.data?.update?.last?.startedAt ?? null, onlyNew, setOnlyNew }),
    [q.data, onlyNew],
  );
  if (!check)
    return (
      <Container className="py-10">
        <PageIntro title="Check not found" />
        <Link href="/cross-checks" className="link">
          See all cross-checks
        </Link>
      </Container>
    );
  return (
    <Container className="py-10">
      <p className="mb-4 text-sm">
        <Link href="/cross-checks" className="link">
          Cross-checks
        </Link>
      </p>
      <PageIntro title={check.title} description={check.what} />
      <dl className="mb-8 grid gap-3 md:grid-cols-2 max-w-5xl">
        <div className="border-l-4 border-[#1d70b8] bg-[#f3f2f1] p-4 text-sm leading-relaxed">
          <dt className="font-bold">Why this is worth knowing</dt>
          <dd className="mt-1">{check.why}</dd>
        </div>
        <div className="border-l-4 border-[#b58800] bg-[#fff7d6] p-4 text-sm leading-relaxed">
          <dt className="font-bold">What this cannot tell you</dt>
          <dd className="mt-1">{check.limits} This check does not suggest wrongdoing.</dd>
        </div>
      </dl>
      {q.isLoading && (
        <p className="flex items-center gap-2 text-sm text-[#505a5f]" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
        </p>
      )}
      {q.isError && (
        <p className="text-sm text-[#942514]" role="alert">
          Could not load this check.
        </p>
      )}
      {q.data && (
        <UpdateCtx.Provider value={ctx}>
          <CheckBody id={check.id} data={q.data.data} />
        </UpdateCtx.Provider>
      )}
      <p className="mt-8 text-xs text-[#505a5f]">Source: {check.sources}. Lists are A to Z by name.</p>
    </Container>
  );
}

function CheckBody({ id, data }: { id: string; data: any }) {
  const [f, setF] = React.useState("");
  switch (id) {
    case "late-registrations":
      return <Late data={data} f={f} setF={setF} />;
    case "aggregated-donations":
      return <Aggregated data={data} f={f} setF={setF} />;
    case "donors-suppliers":
      return <DonorsSuppliers data={data} f={f} setF={setF} />;
    case "meetings-contracts":
    case "gifts-meetings":
      return <DeptOverlap id={id} data={data} f={f} setF={setF} />;
    case "revolving-door":
      return <Revolving data={data} f={f} setF={setF} />;
    case "release-gaps":
      return <Gaps data={data} />;
    case "same-owner":
      return <SameOwner data={data} f={f} setF={setF} />;
    case "interests-speeches":
      return <Speeches data={data} f={f} setF={setF} />;
    default:
      return null;
  }
}

type P = { data: any; f: string; setF: (s: string) => void };

function Toolbar({ f, setF, csvName, rows, count }: { f: string; setF: (s: string) => void; csvName: string; rows: Record<string, unknown>[]; count: string }) {
  return (
    <div className="mb-4 flex flex-wrap items-end gap-4">
      <Filter value={f} onChange={setF} />
      <CsvButton name={csvName} rows={rows} />
      <p className="text-sm text-[#3f474b]" role="status">
        {count}
      </p>
    </div>
  );
}

function Late({ data, f, setF }: P) {
  type E = { recordId: number; kind: string; title: string; amount: number | null; happened: string | null; registered: string | null; days: number };
  const isNew = useIsNew();
  const { onlyNew } = useUpdate();
  const all = (data as { person: Ref; entries: E[] }[]).filter((p) => has(f, p.person.name));
  const nNew = all.filter((p) => isNew(p.entries.map((e) => e.recordId))).length;
  const people = onlyNew ? all.filter((p) => isNew(p.entries.map((e) => e.recordId))) : all;
  const rows = people.flatMap((p) =>
    p.entries.map((e) => ({ MP: p.person.name, Category: e.kind, Amount: e.amount ?? "", "Date received or accepted": e.happened ?? "", "Date registered": e.registered ?? "", "Days between": e.days, Record: `${location.origin}${getRecordRoute(e.recordId)}` })),
  );
  if (!data.length) return <Empty />;
  return (
    <>
      <NewBar n={nNew} />
      <Toolbar f={f} setF={setF} csvName="late-registrations" rows={rows} count={`${people.length} MPs, ${rows.length} entries`} />
      <ul className="grid gap-3">
        {people.map((p) => (
          <Box key={p.person.id}>
            <h2 className="font-bold">
              <Link href={getPersonRoute(p.person.slug)} className="link">
                {p.person.name}
              </Link>
              <MatchTag basis="member" />
            </h2>
            <ul className="mt-2 space-y-1">
              {p.entries.map((e) => (
                <li key={e.recordId} className="text-sm leading-relaxed">
                  <Link href={getRecordRoute(e.recordId)} className="link">
                    {e.kind}
                    {e.amount ? ` (${formatAmount(e.amount)})` : ""}
                  </Link>
                  : received or accepted {day(e.happened)}, registered {day(e.registered)}, <strong>{e.days} days</strong> between the two dates.
                  {isNew([e.recordId]) && <NewTag />}
                </li>
              ))}
            </ul>
          </Box>
        ))}
      </ul>
    </>
  );
}

function Aggregated({ data, f, setF }: P) {
  type G = { donor: string; org: Ref | null; recipient: string; unit: string | null; year: string; items: { recordId: number; date: string | null; amount: number | null }[]; total: number };
  const isNew = useIsNew();
  const basis = useBasis();
  const { onlyNew } = useUpdate();
  const all = (data as G[]).filter((g) => has(f, g.donor, g.recipient));
  const nNew = all.filter((g) => isNew(g.items.map((i) => i.recordId))).length;
  const groups = onlyNew ? all.filter((g) => isNew(g.items.map((i) => i.recordId))) : all;
  const rows = groups.flatMap((g) => g.items.map((i) => ({ Donor: g.donor, Recipient: g.recipient, "Part of": g.unit ?? "", Year: g.year, Date: i.date ?? "", Amount: i.amount ?? "", Record: `${location.origin}${getRecordRoute(i.recordId)}` })));
  if (!data.length) return <Empty />;
  return (
    <>
      <NewBar n={nNew} />
      <Toolbar f={f} setF={setF} csvName="aggregated-donations" rows={rows} count={`${groups.length} giver, receiver and year groups`} />
      <ul className="grid gap-3 md:grid-cols-2">
        {groups.slice(0, 300).map((g, n) => (
          <Box key={n}>
            <h2 className="font-bold break-words">
              <OrgName org={g.org} text={g.donor} /> <span className="font-normal">to</span> {g.recipient}
              {g.unit && g.unit !== "Central Party" ? ` (${g.unit})` : ""}, {g.year}
              {g.org ? <MatchTag basis={basis(g.org.id)} what="Giver" /> : <MatchTag basis="name" label="Giver named in the record, no page" />}
              {isNew(g.items.map((i) => i.recordId)) && <NewTag />}
            </h2>
            <p className="mt-1 text-sm">
              {g.items.length} reported {g.items.length === 1 ? "donation" : "donations"}, adding up to {formatAmount(g.total)}.
            </p>
            <ul className="mt-1 text-sm">
              {g.items.map((i) => (
                <li key={i.recordId}>
                  <Link href={getRecordRoute(i.recordId)} className="link">
                    {day(i.date)}
                  </Link>
                  {i.amount ? ` – ${formatAmount(i.amount)}` : ""}
                </li>
              ))}
            </ul>
          </Box>
        ))}
      </ul>
      {groups.length > 300 && <p className="mt-3 text-sm">Showing the first 300. Use the filter or download the spreadsheet for all of them.</p>}
    </>
  );
}

function DonorsSuppliers({ data, f, setF }: P) {
  type S = { name: string; slug: string | null; type: string | null; count: number; amount: number; first: string | null; last: string | null; recordIds: number[]; inferred: boolean; added: string | null; fromRegister: boolean; dates?: string[] };
  type O = { org: Ref; donations: S[]; contracts: S[] };
  const { since, onlyNew } = useUpdate();
  const basis = useBasis();
  // New: first added in the last update and dated in the 6 months before it (not an older record brought in late).
  const recentFrom = since ? new Date(new Date(since).getTime() - 183 * 86400000).toISOString().slice(0, 10) : null;
  const sideNew = (s: S) => !!(since && s.added && s.added >= since && (!s.last || (recentFrom != null && s.last >= recentFrom)));
  const orgNew = (o: O) => [...o.donations, ...o.contracts].some(sideNew);
  const all = (data as O[]).filter((o) => has(f, o.org.name, ...o.donations.map((d) => d.name), ...o.contracts.map((c) => c.name)));
  const nNew = all.filter(orgNew).length;
  const orgs = onlyNew ? all.filter(orgNew) : all;
  const rows = orgs.flatMap((o) => [
    ...o.donations.map((d) => ({ Organisation: o.org.name, Type: "Donation", "Other side": d.name, Records: d.count, "Amounts stated": d.amount, First: d.first ?? "", Last: d.last ?? "", "Matched by name only": d.inferred ? "Yes" : "No" })),
    ...o.contracts.map((c) => ({ Organisation: o.org.name, Type: "Contract", "Other side": c.name, Records: c.count, "Amounts stated": c.amount, First: c.first ?? "", Last: c.last ?? "", "Matched by name only": c.inferred ? "Yes" : "No" })),
  ]);
  if (!data.length) return <Empty />;
  const Side = ({ title, list, verb, orgId, contracts }: { title: string; list: S[]; verb: string; orgId: number; contracts?: boolean }) => (
    <div className="min-w-0">
      <h3 className="text-sm font-bold">{title}</h3>
      <ul className="mt-1 space-y-1">
        {list.map((s) => (
          <li key={s.name} className="text-sm leading-relaxed">
            {verb}{" "}
            {s.slug ? (
              <Link href={s.type === "person" ? getPersonRoute(s.slug) : getOrganisationRoute(s.slug)} className="link">
                {s.name}
              </Link>
            ) : (
              s.name
            )}
            : {s.count} {s.count === 1 ? "record" : "records"}
            {s.amount ? `, ${money(s.amount)} stated` : ""}, {s.first === s.last ? day(s.first) : `${day(s.first)} to ${day(s.last)}`}
            {contracts ? (
              <MatchTag basis={basis(orgId) === "company" ? "company" : "name"} />
            ) : s.inferred || !s.fromRegister ? (
              <MatchTag basis="name" label={s.inferred ? undefined : "Matched by name in the MP's declaration"} />
            ) : (
              <MatchTag basis={basis(orgId)} />
            )}
            {sideNew(s) && <NewTag />}
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <>
      <NewBar n={nNew} />
      <Toolbar f={f} setF={setF} csvName="donors-also-suppliers" rows={rows} count={`${orgs.length} organisations`} />
      <ul className="grid gap-3">
        {orgs.map((o) => (
          <Box key={o.org.id}>
            <h2 className="text-lg">
              <OrgName org={o.org} />
            </h2>
            <div className="mt-2 grid gap-4 md:grid-cols-2">
              <Side title="Donations it is linked to" list={o.donations} verb="To" orgId={o.org.id} />
              <Side title="Contracts it holds as supplier" list={o.contracts} verb="From" orgId={o.org.id} contracts />
            </div>
            <MiniDates
              caption={`When the donations and contracts of ${o.org.name} are dated`}
              rows={[
                { label: "Donations", kind: "money", dates: o.donations.flatMap((d) => d.dates ?? []) },
                { label: "Contracts", kind: "contract", dates: o.contracts.flatMap((d) => d.dates ?? []) },
              ]}
            />
          </Box>
        ))}
      </ul>
    </>
  );
}

function DeptOverlap({ id, data, f, setF }: P & { id: string }) {
  type O = { name: string; org: Ref | null; byName: boolean; meetings: DItem[]; contracts?: DItem[]; received?: DItem[] };
  const second = id === "meetings-contracts" ? "contracts" : "received";
  const secondTitle = id === "meetings-contracts" ? "Contracts from this department" : "Gifts and hospitality to its ministers";
  const isNew = useIsNew();
  const basis = useBasis();
  const { onlyNew } = useUpdate();
  const oNew = (o: O) => isNew([...o.meetings, ...(o[second] ?? [])].map((i) => i.recordId));
  const filtered = (data as { slug: string; name: string; orgs: O[] }[]).map((d) => ({ ...d, orgs: d.orgs.filter((o) => has(f, o.name, d.name)) }));
  const nNew = filtered.reduce((n, d) => n + d.orgs.filter(oNew).length, 0);
  const depts = filtered.map((d) => ({ ...d, orgs: onlyNew ? d.orgs.filter(oNew) : d.orgs })).filter((d) => d.orgs.length);
  const rows = depts.flatMap((d) =>
    d.orgs.flatMap((o) =>
      [...o.meetings, ...(o[second] ?? [])].map((i) => ({
        Department: d.name,
        Organisation: o.name,
        "Matched by name only": o.byName ? "Yes" : "No",
        Type: i.kind,
        Date: i.date ?? "",
        Minister: i.minister?.name ?? "",
        Detail: i.detail ?? "",
        Amount: i.amount ?? "",
        Record: `${location.origin}${getRecordRoute(i.recordId)}`,
      })),
    ),
  );
  if (!data.length) return <Empty />;
  return (
    <>
      <NewBar n={nNew} />
      <Toolbar f={f} setF={setF} csvName={id} rows={rows} count={`${depts.reduce((n, d) => n + d.orgs.length, 0)} organisations in ${depts.length} departments`} />
      {depts.map((d) => (
        <section key={d.slug} className="mb-8">
          <h2 className="mb-3 text-2xl font-serif font-bold">
            <Link href={`/departments/${d.slug}`} className="link">
              {d.name}
            </Link>
          </h2>
          <ul className="grid gap-3">
            {d.orgs.map((o) => (
              <Box key={o.name}>
                <h3 className="text-lg">
                  <OrgName org={o.org} text={o.name} />
                  {oNew(o) && <NewTag />}
                </h3>
                <p className="mt-1">
                  <MatchTag basis="name" what="Meetings" />
                  {id === "meetings-contracts" ? (
                    <MatchTag basis={o.org && basis(o.org.id) === "company" ? "company" : "name"} what="Contracts" />
                  ) : (
                    <MatchTag basis="name" what="Gifts and hospitality" />
                  )}
                </p>
                <div className="mt-2 grid gap-4 md:grid-cols-2">
                  <div className="min-w-0">
                    <h4 className="text-sm font-bold">Meetings with its ministers</h4>
                    <ul className="mt-1 space-y-1">
                      {o.meetings.map((i) => (
                        <RecordLine key={i.recordId} i={i} />
                      ))}
                    </ul>
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-sm font-bold">{secondTitle}</h4>
                    <ul className="mt-1 space-y-1">
                      {(o[second] ?? []).map((i) => (
                        <RecordLine key={i.recordId} i={i} />
                      ))}
                    </ul>
                  </div>
                </div>
                <MiniDates
                  caption={`When the records of ${o.name} with ${d.name} are dated`}
                  rows={[
                    { label: "Meetings", kind: "contact", dates: o.meetings.map((i) => i.date) },
                    second === "contracts"
                      ? { label: "Contracts", kind: "contract", dates: (o.contracts ?? []).map((i) => i.date) }
                      : { label: "Gifts, hospitality", kind: "gift", dates: (o.received ?? []).map((i) => i.date) },
                  ]}
                />
              </Box>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

function Revolving({ data, f, setF }: P) {
  type A = { recordId: number; date: string | null; person: Ref; role: string; employer: string; org: Ref | null; inferred: boolean; earlier: DItem[]; contracts: DItem[] };
  const isNew = useIsNew();
  const basis = useBasis();
  const { onlyNew } = useUpdate();
  const aNew = (a: A) => isNew([a.recordId, ...a.earlier.map((i) => i.recordId), ...a.contracts.map((i) => i.recordId)]);
  const all = (data.items as A[]).filter((a) => has(f, a.person.name, a.employer));
  const nNew = all.filter(aNew).length;
  const items = onlyNew ? all.filter(aNew) : all;
  const rows = items.flatMap((a) =>
    [...a.earlier, ...a.contracts].map((i) => ({
      Person: a.person.name,
      "New role": a.role,
      Employer: a.employer,
      "Advice date": a.date ?? "",
      "Earlier record type": i.kind,
      "Earlier record date": i.date ?? "",
      Department: i.department ?? "",
      Detail: i.detail ?? "",
      Record: `${location.origin}${getRecordRoute(i.recordId)}`,
    })),
  );
  if (!data.items.length) return <Empty />;
  return (
    <>
      <NewBar n={nNew} />
      <Toolbar f={f} setF={setF} csvName="former-ministers-new-roles" rows={rows} count={`${items.length} appointments with matching records (${data.withoutMatches} others had none)`} />
      <ul className="grid gap-3">
        {items.map((a) => (
          <Box key={a.recordId}>
            <h2 className="text-lg font-bold break-words">
              <Link href={getPersonRoute(a.person.slug)} className="link">
                {a.person.name}
              </Link>
              <span className="font-normal">
                {" "}
                – {a.role}, <OrgName org={a.org} text={a.employer} />
              </span>
              {aNew(a) && <NewTag />}
            </h2>
            <p className="mt-1">
              <MatchTag basis={!a.inferred && a.org && basis(a.org.id) === "company" ? "company" : "name"} what="Employer" />
              {a.earlier.length > 0 && <MatchTag basis="name" what="Earlier records" />}
              {a.contracts.length > 0 && <MatchTag basis={a.org && basis(a.org.id) === "company" ? "company" : "name"} what="Contracts" />}
            </p>
            <p className="mt-1 text-sm">
              ACOBA advice{" "}
              <Link href={getRecordRoute(a.recordId)} className="link">
                dated {day(a.date)}
              </Link>
              .
            </p>
            <MiniDates
              caption={`When the records of ${a.person.name} and ${a.employer} are dated`}
              rows={[
                { label: "Earlier records", kind: "contact", dates: a.earlier.map((i) => i.date) },
                { label: "Contracts", kind: "contract", dates: a.contracts.map((i) => i.date) },
                { label: "ACOBA advice", kind: "advice", dates: [a.date] },
              ]}
            />
            {a.earlier.length > 0 && (
              <>
                <h3 className="mt-3 text-sm font-bold">Their earlier records as a minister with this organisation</h3>
                <ul className="mt-1 space-y-1">
                  {a.earlier.map((i) => (
                    <RecordLine key={i.recordId} i={i} showMinister={false} />
                  ))}
                </ul>
              </>
            )}
            {a.contracts.length > 0 && (
              <>
                <h3 className="mt-3 text-sm font-bold">Government contracts this organisation holds</h3>
                <ul className="mt-1 space-y-1">
                  {a.contracts.map((i) => (
                    <RecordLine key={i.recordId} i={i} showMinister={false} />
                  ))}
                </ul>
              </>
            )}
          </Box>
        ))}
      </ul>
    </>
  );
}

function Gaps({ data }: { data: { quarters: string[]; departments: { slug: string; name: string; counts: Record<string, number>; anyMeetings: boolean }[] } }) {
  const rows = data.departments.map((d) => ({ Department: d.name, ...d.counts }));
  return (
    <>
      <NewBar n={0} />
      <div className="mb-4">
        <CsvButton name="meetings-by-quarter" rows={rows} />
      </div>
      <div className="overflow-x-auto border border-[#b1b4b6] bg-white" tabIndex={0} role="region" aria-label="Meetings by department and quarter">
        <table className="w-full min-w-[720px] text-sm">
          <caption className="sr-only">Number of ministers' meetings we hold, by department and quarter. A dash means none in our data.</caption>
          <thead>
            <tr className="border-b-2 border-[#0b0c0c] text-left">
              <th scope="col" className="p-2">
                Department
              </th>
              {data.quarters.map((q) => (
                <th key={q} scope="col" className="p-2 text-right whitespace-nowrap">
                  {q}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.departments.map((d) => (
              <tr key={d.slug} className="border-b border-[#b1b4b6]">
                <th scope="row" className="p-2 text-left font-normal">
                  <Link href={`/departments/${d.slug}`} className="link">
                    {d.name}
                  </Link>
                </th>
                {data.quarters.map((q) => (
                  <td key={q} className={`p-2 text-right ${d.counts[q] ? "" : "bg-[#fff7d6]"}`}>
                    {d.counts[q] || <span aria-label="none in our data">–</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-[#505a5f]">A dash (shaded) means no meetings in our data for that quarter.</p>
    </>
  );
}

function hansardUrl(date: string | null, debateId: string | null, debate: string | null, id: string) {
  if (!date || !debateId) return null;
  const slug = (debate ?? "debate").replace(/[^A-Za-z0-9]+/g, "");
  return `https://hansard.parliament.uk/Commons/${date}/debates/${debateId}/${slug || "Debate"}#contribution-${id}`;
}

function Speeches({ data, f, setF }: P) {
  type R = { recordId: number; kind: string; date: string | null; amount: number | null; inferred: boolean };
  type S = { id: string; date: string | null; debate: string | null; debateId: string | null; excerpt: string | null };
  type M = { person: Ref; orgs: { org: Ref; matchedName: string; records: R[]; speeches: S[] }[] };
  const isNew = useIsNew();
  const { onlyNew } = useUpdate();
  const pNew = (p: M) => isNew(p.orgs.flatMap((o) => o.records.map((r) => r.recordId)));
  const all = (data as M[]).filter((p) => has(f, p.person.name, ...p.orgs.map((o) => o.org.name)));
  const nNew = all.filter(pNew).length;
  const people = onlyNew ? all.filter(pNew) : all;
  const rows = people.flatMap((p) =>
    p.orgs.flatMap((o) =>
      o.speeches.map((s) => ({
        MP: p.person.name,
        Organisation: o.org.name,
        "Name searched": o.matchedName,
        "Their records with it": o.records.map((r) => `${r.kind} ${r.date ?? ""}`).join("; "),
        "Debate date": s.date ?? "",
        Debate: s.debate ?? "",
        "Words around the name": s.excerpt ?? "",
        Hansard: hansardUrl(s.date, s.debateId, s.debate, s.id) ?? "",
      })),
    ),
  );
  if (!data.length) return <Empty />;
  return (
    <>
      <NewBar n={nNew} />
      <Toolbar f={f} setF={setF} csvName="interests-and-debates" rows={rows} count={`${people.length} MPs, ${rows.length} times a name appears`} />
      <ul className="grid gap-3">
        {people.map((p) => (
          <Box key={p.person.id}>
            <h2 className="text-lg font-bold">
              <Link href={getPersonRoute(p.person.slug)} className="link">
                {p.person.name}
              </Link>
              {pNew(p) && <NewTag />}
            </h2>
            {p.orgs.map((o) => (
              <div key={o.org.id} className="mt-3 border-t border-[#b1b4b6] pt-3">
                <h3 className="font-bold break-words">
                  <OrgName org={o.org} />
                  <MatchTag basis="name" label="Matched by name only (the name appears in the words)" />
                </h3>
                <div className="mt-2 grid gap-4 md:grid-cols-2">
                  <div className="min-w-0">
                    <h4 className="text-sm font-bold">Their records with this organisation</h4>
                    <ul className="mt-1 space-y-1">
                      {o.records.map((r) => (
                        <li key={r.recordId} className="text-sm">
                          <Link href={getRecordRoute(r.recordId)} className="link">
                            {day(r.date)}
                          </Link>
                          {` – ${r.kind}`}
                          {r.amount ? ` (${formatAmount(r.amount)})` : ""}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-sm font-bold">Times “{o.matchedName}” appears in what they said</h4>
                    <ul className="mt-1 space-y-2">
                      {o.speeches.slice(0, 10).map((s) => {
                        const url = hansardUrl(s.date, s.debateId, s.debate, s.id);
                        return (
                          <li key={s.id} className="text-sm leading-relaxed">
                            <span className="font-bold">{day(s.date)}</span>
                            {s.debate ? `, ${s.debate}` : ""}
                            {url && (
                              <>
                                {" – "}
                                <a href={url} className="link" target="_blank" rel="noreferrer">
                                  read it in Hansard
                                </a>
                              </>
                            )}
                            {s.excerpt && <blockquote className="mt-1 border-l-4 border-[#b1b4b6] pl-2 text-[#3f474b] break-words">{s.excerpt}</blockquote>}
                          </li>
                        );
                      })}
                    </ul>
                    {o.speeches.length > 10 && <p className="mt-1 text-xs">And {o.speeches.length - 10} more in the spreadsheet download.</p>}
                  </div>
                </div>
              </div>
            ))}
          </Box>
        ))}
      </ul>
    </>
  );
}

function SameOwner({ data, f, setF }: P) {
  type Money = { donations: number; donationTotal: number; contracts: number; contractTotal: number; first: string | null; last: string | null };
  type C = { org: Ref; companyNumber: string; role: string | null; from: string | null; to: string | null; money: Money };
  type G = {
    kind: "parent" | "director" | "psc";
    key: string;
    name: string;
    people: string[];
    verified: boolean;
    parentOrg: Ref | null;
    parentNumber: string | null;
    parentMoney: Money | null;
    companies: C[];
    totals: { donations: number; donationTotal: number; contracts: number; contractTotal: number };
  };
  const KIND = {
    parent: { title: "Same parent company", line: "Companies House lists this company as having significant control of:" },
    director: { title: "Same director or officer", line: "Companies House lists, each under one officer ID, as an officer of all of:" },
    psc: { title: "Same person with significant control", line: "Companies House lists a person with this name and month and year of birth as having significant control of:" },
  } as const;
  const [kind, setKind] = React.useState<"" | G["kind"]>("");
  const groups = (data as G[]).filter((g) => (!kind || g.kind === kind) && has(f, ...g.people, ...g.companies.map((c) => c.org.name)));
  const moneyText = (m: Money) =>
    [
      m.donations ? `${m.donations} ${m.donations === 1 ? "donation" : "donations"}${m.donationTotal ? ` (${formatAmount(m.donationTotal)} stated)` : ""}` : null,
      m.contracts ? `${m.contracts} ${m.contracts === 1 ? "contract" : "contracts"}${m.contractTotal ? ` (${formatAmount(m.contractTotal)} stated)` : ""}` : null,
    ]
      .filter(Boolean)
      .join(", ") || "no donations or contracts in our data";
  const rows = groups.flatMap((g) =>
    g.companies.map((c) => ({
      Link: KIND[g.kind].title,
      "Owner, controller or director": g.kind === "director" ? g.people.join("; ") : g.name,
      "Matched by name and birth date only": g.verified ? "No" : "Yes",
      Company: c.org.name,
      "Company number": c.companyNumber,
      Role: c.role ?? "",
      From: c.from ?? "",
      To: c.to ?? "",
      Donations: c.money.donations,
      "Donations, amounts stated": c.money.donationTotal,
      Contracts: c.money.contracts,
      "Contracts, amounts stated": c.money.contractTotal,
    })),
  );
  if (!data.length) return <Empty />;
  return (
    <>
      <NewBar n={0} />
      <div className="mb-4 flex flex-wrap items-end gap-4">
        <Filter value={f} onChange={setF} />
        <label className="block text-sm font-bold">
          Show
          <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className="mt-1 block border-2 border-[#0b0c0c] bg-white px-2 py-1.5 font-normal">
            <option value="">All kinds of link</option>
            <option value="parent">Same parent company</option>
            <option value="director">Same director or officer</option>
            <option value="psc">Same person with significant control</option>
          </select>
        </label>
        <CsvButton name="same-owner" rows={rows} />
        <p className="text-sm text-[#3f474b]" role="status">
          {groups.length} groups
        </p>
      </div>
      <ul className="grid gap-3">
        {groups.slice(0, 300).map((g) => (
          <Box key={`${g.kind}|${g.key}`}>
            <p className="text-xs font-bold uppercase tracking-wide text-[#505a5f]">{KIND[g.kind].title}</p>
            <h2 className="text-lg font-bold break-words">
              {g.parentOrg ? <OrgName org={g.parentOrg} /> : g.kind === "director" ? g.people.join("; ") : g.name}
              {g.parentNumber && <span className="font-normal text-sm"> (company {g.parentNumber})</span>}
              {g.verified ? (
                <MatchTag basis={g.kind === "director" ? "officer" : "company"} />
              ) : (
                <MatchTag basis="name" label="Matched by name and birth month and year" />
              )}
            </h2>
            {g.parentMoney && (g.parentMoney.donations > 0 || g.parentMoney.contracts > 0) && (
              <p className="mt-1 text-sm">Its own records here: {moneyText(g.parentMoney)}.</p>
            )}
            <p className="mt-2 text-sm">{KIND[g.kind].line}</p>
            <ul className="mt-1 space-y-1">
              {g.companies.map((c) => (
                <li key={c.org.id} className="text-sm leading-relaxed">
                  <OrgName org={c.org} /> (company {c.companyNumber}
                  {c.role && g.kind === "director" ? `, ${c.role.replace(/-/g, " ")}` : ""}
                  {c.from ? `, from ${day(c.from)}` : ""}
                  {c.to ? ` to ${day(c.to)}` : ""}): {moneyText(c.money)}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-sm font-bold">
              Together: {moneyText({ ...g.totals, first: null, last: null })}.
            </p>
          </Box>
        ))}
      </ul>
      {groups.length > 300 && <p className="mt-3 text-sm">Showing the first 300. Use the filter or download the spreadsheet for all of them.</p>}
    </>
  );
}
