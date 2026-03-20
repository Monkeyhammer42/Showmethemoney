import * as React from "react";
import { useSearch } from "wouter";
import { Container, PageIntro, EntityCard, EmptyState, Badge } from "@/components/shared";
import { useGlobalSearch, getGlobalSearchQueryKey } from "@workspace/api-client-react";
import { Search as SearchIcon, Loader2, AlertCircle } from "lucide-react";

const PARTY_OPTIONS = ["", "Labour", "Conservative", "Liberal Democrat", "Green Party", "SNP", "Plaid Cymru", "Reform UK"];
const CHAMBER_OPTIONS = ["", "House of Commons", "House of Lords"];
const SECTOR_OPTIONS = ["", "Energy", "Finance", "Defence", "Property", "Healthcare", "Technology", "Media", "Other"];

export default function Search() {
  const searchString = useSearch();
  const searchParams = new URLSearchParams(searchString);
  const query = searchParams.get("q") || "";
  const type = (searchParams.get("type") || "all") as "all" | "person" | "organisation" | "appg" | "council";
  const party = searchParams.get("party") || "";
  const sector = searchParams.get("sector") || "";
  const chamber = searchParams.get("chamber") || "";

  const searchParamsObj = React.useMemo(
    () => ({ q: query, party: party || undefined, sector: sector || undefined, chamber: chamber || undefined }),
    [query, party, sector, chamber],
  );

  const { data, isLoading, isError } = useGlobalSearch(
    searchParamsObj,
    { query: { queryKey: getGlobalSearchQueryKey(searchParamsObj), enabled: query.length > 0 } }
  );

  function setFilter(key: "party" | "sector" | "chamber", value: string) {
    const nextParams = new URLSearchParams(searchParams);
    if (value) nextParams.set(key, value);
    else nextParams.delete(key);
    window.history.replaceState({}, "", `/search${nextParams.toString() ? `?${nextParams.toString()}` : ""}`);
  }

  const results = data?.results ?? [];
  const counts = {
    all: results.length,
    person: results.filter((r) => r.entityType === "person").length,
    organisation: results.filter((r) => r.entityType === "organisation").length,
    appg: results.filter((r) => r.entityType === "appg").length,
    council: results.filter((r) => r.entityType === "council").length,
  };

  const filteredResults =
    type === "all" ? results : results.filter((r) => r.entityType === type);

  function setType(next: typeof type) {
    const nextParams = new URLSearchParams(searchParams);
    if (next === "all") nextParams.delete("type");
    else nextParams.set("type", next);
    const nextSearch = nextParams.toString();
    window.history.replaceState({}, "", `/search${nextSearch ? `?${nextSearch}` : ""}`);
  }

  return (
    <Container className="py-12 min-w-0">
      <PageIntro 
        title="Search Results" 
        description={query ? `Showing results for "${query}"` : "Enter a search term to find people, organisations, APPGs, and councils."} 
      />

      {!query && (
        <EmptyState 
          icon={SearchIcon}
          title="Ready to search" 
          description="Use the search bar in the header to find political entities." 
        />
      )}

      {isLoading && (
        <div className="py-20 flex flex-col items-center justify-center text-muted-foreground">
          <Loader2 className="w-10 h-10 animate-spin mb-4 text-primary" />
          <p>Searching records...</p>
        </div>
      )}

      {isError && (
        <EmptyState 
          icon={AlertCircle}
          title="Search failed" 
          description="There was an error connecting to the database. Please try again later." 
        />
      )}

      {data && data.results.length === 0 && (
        <EmptyState 
          icon={SearchIcon}
          title="No results found" 
          description={`We couldn't find any exact matches for "${query}". Try using different keywords or checking your spelling.`} 
        />
      )}

      {data && data.results.length > 0 && (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <span className="text-sm text-muted-foreground">Filter by:</span>
            <select
              value={party}
              onChange={(e) => setFilter("party", e.target.value)}
              className="rounded-md border border-input bg-background px-3 py-1.5 text-sm"
            >
              {PARTY_OPTIONS.map((p) => (
                <option key={p || "_"} value={p}>{p || "All parties"}</option>
              ))}
            </select>
            <select
              value={chamber}
              onChange={(e) => setFilter("chamber", e.target.value)}
              className="rounded-md border border-input bg-background px-3 py-1.5 text-sm"
            >
              {CHAMBER_OPTIONS.map((c) => (
                <option key={c || "_"} value={c}>{c || "All chambers"}</option>
              ))}
            </select>
            <select
              value={sector}
              onChange={(e) => setFilter("sector", e.target.value)}
              className="rounded-md border border-input bg-background px-3 py-1.5 text-sm"
            >
              {SECTOR_OPTIONS.map((s) => (
                <option key={s || "_"} value={s}>{s || "All sectors"}</option>
              ))}
            </select>
            {(party || sector || chamber) && (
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
              title="No results for this filter"
              description="Try a different filter or broaden your search terms."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredResults.map((result) => (
                <EntityCard
                  key={`${result.entityType}-${result.id}`}
                  name={result.label}
                  subtitle={result.subtitle}
                  entityType={result.entityType}
                  slug={result.slug}
                />
              ))}
            </div>
          )}
        </>
      )}
    </Container>
  );
}
