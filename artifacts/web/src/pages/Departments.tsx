import * as React from "react";
import { Link, useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Download, Loader2 } from "lucide-react";
import { Container, PageIntro, Window } from "@/components/shared";
import { downloadCsv, formatAmount } from "@/lib/connections";
import { getOrganisationRoute, getPersonRoute, getRecordRoute } from "@/lib/routes";

type Summary = { slug: string; name: string; meetings: number; hospitality: number; gifts: number; contracts: number };
type Item = {
  recordId: number;
  kind: "meeting" | "hospitality" | "gift" | "contract";
  date: string | null;
  minister: { name: string; slug: string } | null;
  organisation: { id: number; name: string; slug: string } | null;
  otherText: string | null;
  detail: string | null;
  amount: number | null;
  inferred: boolean;
};

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(res.status === 404 ? "Not found" : "Could not load this");
  return res.json() as Promise<T>;
}

const KIND = {
  meeting: { title: "Meetings with ministers", who: "Met", what: "Purpose" },
  hospitality: { title: "Hospitality received by ministers", who: "Offered by", what: "Type" },
  gift: { title: "Gifts received by ministers", who: "From", what: "Gift" },
  contract: { title: "Contracts it awarded", who: "Supplier", what: "Contract" },
} as const;
type Kind = keyof typeof KIND;
const KINDS: Kind[] = ["meeting", "hospitality", "gift", "contract"];

const norm = (s: string) => s.toLowerCase().replace(/&/g, " and ").replace(/\b(ltd|limited|plc|llp|inc|uk)\b/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const otherName = (i: Item) => i.organisation?.name ?? i.otherText ?? "Not given";
const otherKey = (i: Item) => (i.organisation ? `o${i.organisation.id}` : `t${norm(i.otherText ?? "")}`);

function dayText(d: string | null) {
  if (!d) return "No date given";
  const dt = new Date(d);
  return Number.isNaN(dt.getTime()) ? d : dt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function DepartmentsIndex() {
  const q = useQuery({ queryKey: ["departments"], queryFn: () => getJson<{ departments: Summary[] }>("/api/departments"), staleTime: 5 * 60_000 });
  return (
    <Container className="py-10">
      <PageIntro
        title="Government departments"
        description="For each department: the meetings, hospitality and gifts its ministers declared, and the contracts it awarded to organisations on this site. From GOV.UK transparency releases and Contracts Finder."
      />
      {q.isLoading && (
        <p className="flex items-center gap-2 text-sm text-[#505a5f]" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
        </p>
      )}
      {q.isError && <p className="text-sm text-[#942514]" role="alert">Could not load the departments.</p>}
      {q.data && (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {q.data.departments.map((d) => (
            <li key={d.slug} className="border border-[#b1b4b6] bg-white p-3">
              <Link href={`/departments/${d.slug}`} className="link font-bold break-words">
                {d.name}
              </Link>
              <p className="mt-1 text-sm text-[#3f474b]">
                {d.meetings} meetings · {d.hospitality} hospitality · {d.gifts} gifts · {d.contracts} contracts
              </p>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-6 text-xs text-[#505a5f]">Departments are listed A to Z. Counts are of the records we hold, not a measure of anything.</p>
    </Container>
  );
}

export function DepartmentPage() {
  const { slug } = useParams<{ slug: string }>();
  const q = useQuery({
    queryKey: ["department", slug],
    queryFn: () => getJson<{ slug: string; name: string; items: Item[] }>(`/api/departments/${encodeURIComponent(slug)}`),
    staleTime: 5 * 60_000,
  });
  const [filter, setFilter] = React.useState("");

  if (q.isLoading)
    return (
      <Container className="py-10">
        <p className="flex items-center gap-2 text-sm text-[#505a5f]" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
        </p>
      </Container>
    );
  if (q.isError || !q.data)
    return (
      <Container className="py-10">
        <h1 className="text-3xl font-bold">Department not found</h1>
        <p className="mt-2">
          <Link href="/departments" className="link">
            See all departments
          </Link>
        </p>
      </Container>
    );

  const d = q.data;
  const f = norm(filter);
  const items = f ? d.items.filter((i) => norm(`${otherName(i)} ${i.minister?.name ?? ""} ${i.detail ?? ""}`).includes(f)) : d.items;

  // Organisations that appear in more than one of the four lists.
  const kindsByOrg = new Map<string, { name: string; org: Item["organisation"]; kinds: Set<Kind> }>();
  for (const i of d.items) {
    if (!i.organisation && !i.otherText) continue;
    const k = otherKey(i);
    if (!kindsByOrg.has(k)) kindsByOrg.set(k, { name: otherName(i), org: i.organisation, kinds: new Set() });
    kindsByOrg.get(k)!.kinds.add(i.kind);
  }
  const overlap = [...kindsByOrg.values()].filter((x) => x.kinds.size > 1).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <Container className="py-10">
      <p className="mb-2 text-sm">
        <Link href="/departments" className="link">
          All departments
        </Link>
      </p>
      <PageIntro
        title={d.name}
        description="Meetings, hospitality and gifts declared by this department's ministers, and contracts it awarded to organisations on this site. Newest first."
      />
      <nav aria-label="On this page" className="mb-6 flex flex-wrap gap-2 text-sm">
        {KINDS.map((k) => (
          <a key={k} href={`#${k}`} className="btn-bevel !py-1">
            {KIND[k].title} ({d.items.filter((i) => i.kind === k).length})
          </a>
        ))}
        <a href="#overlap" className="btn-bevel !py-1">
          In more than one list ({overlap.length})
        </a>
      </nav>

      <div className="mb-6 max-w-xl">
        <label htmlFor="dept-filter" className="text-sm font-bold">
          Find an organisation, minister or subject
        </label>
        <input
          id="dept-filter"
          type="search"
          className="mt-1 block w-full border-2 border-[#0b0c0c] bg-white p-2"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="For example: BAE, energy, Starmer"
        />
        {filter && (
          <p className="mt-1 text-sm text-[#3f474b]" role="status">
            {items.length} matching records
          </p>
        )}
      </div>

      <div className="space-y-8">
        {KINDS.map((k) => (
          <KindSection key={k} kind={k} items={items.filter((i) => i.kind === k)} deptName={d.name} slug={d.slug} />
        ))}

        <section id="overlap" className="scroll-mt-28">
          <Window title={`Organisations in more than one list (${overlap.length})`} bodyClassName="p-4">
            <p className="mb-3 text-sm text-[#3f474b]">
              Organisations named in two or more of the lists above for {d.name}. Organisations are matched by their page on this site, or by the same name where the release gives no
              page. Appearing in more than one list does not suggest that one led to another, or any wrongdoing.
            </p>
            {overlap.length === 0 ? (
              <p className="text-sm text-[#505a5f]">None.</p>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {overlap.map((o) => (
                  <li key={o.name} className="border border-[#b1b4b6] bg-white p-2 text-sm">
                    {o.org ? (
                      <Link href={getOrganisationRoute(o.org.slug)} className="link font-bold">
                        {o.name}
                      </Link>
                    ) : (
                      <strong>{o.name}</strong>
                    )}
                    <span className="block text-[#3f474b]">{KINDS.filter((k) => o.kinds.has(k)).map((k) => KIND[k].title.toLowerCase()).join(", ")}</span>
                    {o.org && (
                      <Link href={`/connections?start=${encodeURIComponent(`organisation:${o.org.id}`)}&view=timeline`} className="link text-xs">
                        See its timeline
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Window>
        </section>
      </div>
    </Container>
  );
}

function KindSection({ kind, items, deptName, slug }: { kind: Kind; items: Item[]; deptName: string; slug: string }) {
  const [shown, setShown] = React.useState(50);
  const meta = KIND[kind];
  const csv = () =>
    downloadCsv(
      `${slug}-${kind}.csv`,
      ["Date", "Minister", meta.who, meta.what, "Amount stated (GBP)", "Inferred link", "Record id"],
      items.map((i) => [i.date, i.minister?.name ?? null, otherName(i), i.detail, i.amount, i.inferred ? "yes" : "no", i.recordId]),
    );
  return (
    <section id={kind} className="scroll-mt-28">
      <Window title={`${meta.title} (${items.length})`} bodyClassName="p-4">
        {items.length === 0 ? (
          <p className="text-sm text-[#505a5f]">None in the records we hold for {deptName}.</p>
        ) : (
          <>
            <button type="button" className="btn-bevel mb-3 !py-1 text-sm" onClick={csv}>
              <Download className="h-4 w-4" aria-hidden="true" /> Download as CSV
            </button>
            <ul className="space-y-2">
              {items.slice(0, shown).map((i) => (
                <li key={i.recordId} className={"border bg-white p-2 text-sm " + (i.inferred ? "border-dashed border-[#6f4d00]" : "border-[#b1b4b6]")}>
                  <p className="text-xs text-[#505a5f]">Occurred on {dayText(i.date)}</p>
                  <p className="break-words">
                    {i.minister && (
                      <>
                        <Link href={getPersonRoute(i.minister.slug)} className="link font-bold">
                          {i.minister.name}
                        </Link>
                        {" · "}
                      </>
                    )}
                    <span className="text-[#505a5f]">{meta.who}: </span>
                    {i.organisation ? (
                      <Link href={getOrganisationRoute(i.organisation.slug)} className="link">
                        {i.organisation.name}
                      </Link>
                    ) : (
                      (i.otherText ?? "Not given")
                    )}
                  </p>
                  {i.detail && (
                    <p className="break-words text-[#3f474b]">
                      <span className="text-[#505a5f]">{meta.what}: </span>
                      {i.detail}
                    </p>
                  )}
                  <p className="flex flex-wrap gap-x-3 text-xs text-[#505a5f]">
                    {i.amount != null && <span className="font-bold text-[#0b0c0c]">{formatAmount(i.amount)} stated</span>}
                    {i.inferred && <span className="font-bold text-[#6f4d00]">Minister or organisation matched by name only</span>}
                    <Link href={getRecordRoute(i.recordId)} className="link py-1">
                      Record {i.recordId}
                    </Link>
                  </p>
                </li>
              ))}
            </ul>
            {items.length > shown && (
              <button type="button" className="btn-bevel mt-3 !py-1 text-sm" onClick={() => setShown((n) => n + 100)}>
                Show {Math.min(100, items.length - shown)} more
              </button>
            )}
          </>
        )}
      </Window>
    </section>
  );
}
