import * as React from "react";
import { useSearch, useLocation, Link } from "wouter";
import { Container, PageIntro, EntityCard, EmptyState, Badge } from "@/components/shared";
import { useGlobalSearch, getGlobalSearchQueryKey } from "@workspace/api-client-react";
import { Search as SearchIcon, Loader2, AlertCircle } from "lucide-react";
import { Card } from "@/components/shared";

type Result = { id: number; label: string; slug: string; entityType: string; subtitle?: string | null };
const isDonor = (r: Result) => r.entityType === "organisation" && r.subtitle === "Individual donor";
/** "Mr Gary  Lubner" → "gary lubner". Used only to show same-name donor entries together, never to merge them. */
const donorKey = (name: string) => {
  let n = name.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  for (let i = 0; i < 3; i++) n = n.replace(/^(mr|mrs|ms|miss|mx|dr|prof|sir|dame|lord|lady|baroness|the rt hon|rt hon) /, "").replace(/ (obe|mbe|cbe|kbe|dbe|kc|qc)$/, "").trim();
  return n;
};
type Item = { kind: "one"; r: Result } | { kind: "group"; name: string; entries: Result[] };

/** Individual donors with close names, shown on one card. Exact matches are already one page; these stay separate. */
function DonorGroupCard({ name, entries }: { name: string; entries: Result[] }) {
  return (
    <Card className="p-5 h-full flex flex-col">
      <Badge variant="outline" className="mb-3 uppercase tracking-wider text-[10px] self-start">Person · Individual donor</Badge>
      <h3 className="text-lg font-bold text-foreground leading-tight">{name}</h3>
      <p className="mt-2 text-sm">
        {entries.length} Electoral Commission donor entries have close names. Entries with exactly the same name and donor type are already combined into one page (a name match, so inferred). These differ slightly, or have a different donor type, so they stay apart and are listed for review.
      </p>
      <ul className="mt-2 text-sm list-disc pl-5">
        {entries.map((e) => (
          <li key={e.id}>
            <Link href={`/organisation/${e.slug}`} className="link">
              {e.label}
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

const PARTY_OPTIONS = ["", "Labour", "Conservative", "Liberal Democrat", "Green Party", "SNP", "Plaid Cymru", "Reform UK"];
const CHAMBER_OPTIONS = ["", "House of Commons", "House of Lords"];
const SECTOR_OPTIONS = ["", "Energy", "Finance", "Defence", "Property", "Healthcare", "Technology", "Media", "Other"];

export default function Search() {
  const searchString = useSearch();
  const [, setLocation] = useLocation();
  const searchParams = new URLSearchParams(searchString);
  const query = searchParams.get("q") || "";
  const type = (searchParams.get("type") || "all") as "all" | "person" | "organisation" | "appg" | "council";
  const party = searchParams.get("party") || "";
  const sector = searchParams.get("sector") || "";
  const chamber = searchParams.get("chamber") || "";
  const hasParliament = searchParams.get("hasParliament") === "1";
  const hasAppgLinks = searchParams.get("hasAppgLinks") === "1";

  const searchParamsObj = React.useMemo(
    () => ({ q: query, party: party || undefined, sector: sector || undefined, chamber: chamber || undefined }),
    [query, party, sector, chamber],
  );
  const searchParamsWithSignals = React.useMemo(
    () => ({
      ...searchParamsObj,
      hasParliament: hasParliament || undefined,
      hasAppgLinks: hasAppgLinks || undefined,
    }),
    [searchParamsObj, hasParliament, hasAppgLinks],
  );

  const { data, isLoading, isError } = useGlobalSearch(
    searchParamsWithSignals,
    { query: { queryKey: getGlobalSearchQueryKey(searchParamsWithSignals), enabled: query.length > 0 } }
  );

  function setFilter(key: "party" | "sector" | "chamber", value: string) {
    const nextParams = new URLSearchParams(searchParams);
    if (value) nextParams.set(key, value);
    else nextParams.delete(key);
    window.history.replaceState({}, "", `/search${nextParams.toString() ? `?${nextParams.toString()}` : ""}`);
  }

  function setSignalFilter(key: "hasParliament" | "hasAppgLinks", value: boolean) {
    const nextParams = new URLSearchParams(searchParams);
    if (value) nextParams.set(key, "1");
    else nextParams.delete(key);
    window.history.replaceState({}, "", `/search${nextParams.toString() ? `?${nextParams.toString()}` : ""}`);
  }

  const results = data?.results ?? [];
  const counts = {
    all: results.length,
    // Individual donors are people, even though their pages sit with organisations.
    person: results.filter((r) => r.entityType === "person" || isDonor(r)).length,
    organisation: results.filter((r) => r.entityType === "organisation" && !isDonor(r)).length,
    appg: results.filter((r) => r.entityType === "appg").length,
    council: results.filter((r) => r.entityType === "council").length,
  };

  const filteredResults =
    type === "all"
      ? results
      : type === "person"
        ? results.filter((r) => r.entityType === "person" || isDonor(r))
        : type === "organisation"
          ? results.filter((r) => r.entityType === "organisation" && !isDonor(r))
          : results.filter((r) => r.entityType === type);
  const items: Item[] = [];
  {
    const groups = new Map<string, Result[]>();
    for (const r of filteredResults) if (isDonor(r)) groups.set(donorKey(r.label), [...(groups.get(donorKey(r.label)) ?? []), r]);
    const done = new Set<string>();
    for (const r of filteredResults) {
      if (!isDonor(r)) {
        items.push({ kind: "one", r });
        continue;
      }
      const k = donorKey(r.label);
      const g = groups.get(k)!;
      if (g.length < 2) items.push({ kind: "one", r });
      else if (!done.has(k)) {
        done.add(k);
        items.push({ kind: "group", name: r.label.replace(/^(mr|mrs|ms|miss|dr) /i, "").replace(/\s+/g, " "), entries: g });
      }
    }
  }

  function setType(next: typeof type) {
    const nextParams = new URLSearchParams(searchParams);
    if (next === "all") nextParams.delete("type");
    else nextParams.set("type", next);
    const nextSearch = nextParams.toString();
    window.history.replaceState({}, "", `/search${nextSearch ? `?${nextSearch}` : ""}`);
  }

  const [draftQuery, setDraftQuery] = React.useState(query);
  React.useEffect(() => {
    setDraftQuery(query);
  }, [query]);

  function applySearch(nextQ: string) {
    const trimmed = nextQ.trim();
    const nextParams = new URLSearchParams(searchParams);
    if (trimmed) nextParams.set("q", trimmed);
    else nextParams.delete("q");
    const qs = nextParams.toString();
    setLocation(`/search${qs ? `?${qs}` : ""}`);
  }

  return (
    <Container className="py-12 min-w-0">
      <PageIntro 
        title="Search" 
        description={query ? `Results for "${query}"` : "Search people, organisations, APPGs, and councils. Use the filters to narrow by party, sector, or chamber."} 
      />

      <form
        className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-center"
        onSubmit={(e) => {
          e.preventDefault();
          applySearch(draftQuery);
        }}
        role="search"
        aria-label="Global entity search"
      >
        <div className="flex flex-1 min-w-0 rounded-xl border border-border bg-background shadow-sm focus-within:ring-2 focus-within:ring-primary/25 overflow-hidden">
          <div className="pl-4 flex items-center text-muted-foreground shrink-0">
            <SearchIcon className="w-5 h-5" aria-hidden />
          </div>
          <input
            type="search"
            name="q"
            value={draftQuery}
            onChange={(e) => setDraftQuery(e.target.value)}
            placeholder="Search by name, constituency, organisation…"
            className="flex-1 min-w-0 px-3 py-3 text-base bg-transparent outline-none"
            autoComplete="off"
            enterKeyHint="search"
          />
          <button
            type="submit"
            className="shrink-0 px-5 py-3 text-sm font-medium bg-primary text-primary-foreground hover:bg-primary/90"
          >
            Search
          </button>
        </div>
      </form>

      {!query && (
        <EmptyState 
          icon={SearchIcon}
          title="What are you looking for?" 
          description="Enter a query above and press Search (or use the header search). Add party, sector, or chamber filters once you have results." 
        />
      )}

      {isLoading && (
        <div className="py-20 flex flex-col items-center justify-center text-muted-foreground">
          <Loader2 className="w-10 h-10 animate-spin mb-4 text-primary" />
          <p>Searching...</p>
        </div>
      )}

      {isError && (
        <EmptyState 
          icon={AlertCircle}
          title="Search failed" 
          description="Something went wrong. Please try again." 
        />
      )}

      {data && data.results.length === 0 && (
        <>
          <EmptyState 
            icon={SearchIcon}
            title="No matches" 
            description={`Nothing found for "${query}". Try different terms or relax the filters.`} 
          />
          <p className="text-center text-sm">
            <Link href="/coverage" className="link">Not found? See what's covered</Link>
          </p>
        </>
      )}

      {data && data.results.length > 0 && (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <span className="text-sm font-medium text-muted-foreground">Narrow by</span>
            <select
              aria-label="Party"
              value={party}
              onChange={(e) => setFilter("party", e.target.value)}
              className="rounded-md border border-input bg-background px-3 py-1.5 text-sm"
            >
              {PARTY_OPTIONS.map((p) => (
                <option key={p || "_"} value={p}>{p || "All parties"}</option>
              ))}
            </select>
            <select
              aria-label="Chamber"
              value={chamber}
              onChange={(e) => setFilter("chamber", e.target.value)}
              className="rounded-md border border-input bg-background px-3 py-1.5 text-sm"
            >
              {CHAMBER_OPTIONS.map((c) => (
                <option key={c || "_"} value={c}>{c || "All chambers"}</option>
              ))}
            </select>
            <select
              aria-label="Sector"
              value={sector}
              onChange={(e) => setFilter("sector", e.target.value)}
              className="rounded-md border border-input bg-background px-3 py-1.5 text-sm"
            >
              {SECTOR_OPTIONS.map((s) => (
                <option key={s || "_"} value={s}>{s || "All sectors"}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setSignalFilter("hasParliament", !hasParliament)}
              className={`rounded-md border px-3 py-1.5 text-sm ${hasParliament ? "border-primary bg-primary/10 text-primary" : "border-input bg-background"}`}
            >
              Has Parliament profile
            </button>
            <button
              type="button"
              onClick={() => setSignalFilter("hasAppgLinks", !hasAppgLinks)}
              className={`rounded-md border px-3 py-1.5 text-sm ${hasAppgLinks ? "border-primary bg-primary/10 text-primary" : "border-input bg-background"}`}
            >
              Has APPG links
            </button>
            {(party || sector || chamber || hasParliament || hasAppgLinks) && (
              <Badge variant="neutral" className="ml-1">
                Advanced filters
              </Badge>
            )}
          </div>
          <div className="mb-6 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setType("all")}
              className={`rounded-full px-3 py-1 text-sm border ${type === "all" ? "bg-primary text-primary-foreground border-primary" : "bg-background text-foreground border-border"}`}
            >
              All <span className="opacity-80">({counts.all})</span>
            </button>
            <button
              type="button"
              onClick={() => setType("person")}
              className={`rounded-full px-3 py-1 text-sm border ${type === "person" ? "bg-primary text-primary-foreground border-primary" : "bg-background text-foreground border-border"}`}
            >
              People <span className="opacity-80">({counts.person})</span>
            </button>
            <button
              type="button"
              onClick={() => setType("organisation")}
              className={`rounded-full px-3 py-1 text-sm border ${type === "organisation" ? "bg-primary text-primary-foreground border-primary" : "bg-background text-foreground border-border"}`}
            >
              Organisations <span className="opacity-80">({counts.organisation})</span>
            </button>
            <button
              type="button"
              onClick={() => setType("appg")}
              className={`rounded-full px-3 py-1 text-sm border ${type === "appg" ? "bg-primary text-primary-foreground border-primary" : "bg-background text-foreground border-border"}`}
            >
              APPGs <span className="opacity-80">({counts.appg})</span>
            </button>
            <button
              type="button"
              onClick={() => setType("council")}
              className={`rounded-full px-3 py-1 text-sm border ${type === "council" ? "bg-primary text-primary-foreground border-primary" : "bg-background text-foreground border-border"}`}
            >
              Councils <span className="opacity-80">({counts.council})</span>
            </button>
            {type !== "all" && (
              <Badge variant="neutral" className="ml-2">
                Filter: {type}
              </Badge>
            )}
          </div>

          {filteredResults.length === 0 ? (
            <EmptyState
              icon={SearchIcon}
              title="No results with these filters"
              description="Change or clear a filter to see more results."
            />
          ) : (
            <>
            <h2 className="sr-only">Results</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {items.map((it) =>
                it.kind === "group" ? (
                  <DonorGroupCard key={`group-${it.entries[0]!.id}`} name={it.name} entries={it.entries} />
                ) : (
                  <EntityCard
                    key={`${it.r.entityType}-${it.r.id}`}
                    name={it.r.label}
                    subtitle={isDonor(it.r) ? "Gave donations recorded by the Electoral Commission" : it.r.subtitle}
                    entityType={it.r.entityType}
                    badge={isDonor(it.r) ? "Person · Individual donor" : it.r.subtitle === "Named in ministers' gifts or hospitality" ? "Named giver" : undefined}
                    slug={it.r.slug}
                  />
                ),
              )}
            </div>
            </>
          )}
        </>
      )}
    </Container>
  );
}
