import React, { useEffect } from "react";
import { useSearch } from "wouter";
import { Container, PageIntro, EntityCard, EmptyState } from "@/components/shared";
import { useGlobalSearch, getGlobalSearchQueryKey } from "@workspace/api-client-react";
import { Search as SearchIcon, Loader2, AlertCircle } from "lucide-react";

export default function Search() {
  const searchString = useSearch();
  const searchParams = new URLSearchParams(searchString);
  const query = searchParams.get("q") || "";

  const { data, isLoading, isError } = useGlobalSearch(
    { q: query },
    { query: { queryKey: getGlobalSearchQueryKey({ q: query }), enabled: query.length > 0 } }
  );

  return (
    <Container className="py-12">
      <PageIntro 
        title="Search Results" 
        description={query ? `Showing results for "${query}"` : "Enter a search term to find people, organisations, and APPGs."} 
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
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {data.results.map((result) => (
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
    </Container>
  );
}
