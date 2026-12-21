import React, { useState, useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { Search, Loader2 } from "lucide-react";
import { useDebounce } from "use-debounce";
import { useGetAutocomplete, getGetAutocompleteQueryKey } from "@workspace/api-client-react";
import { getEntityRouteFromParts } from "@/lib/routes";
import { formatEntityTypeLabel } from "@/lib/format";

export function HeaderSearch() {
  const [, setLocation] = useLocation();
  const [query, setQuery] = useState("");
  const [debouncedQuery] = useDebounce(query, 300);
  const [isOpen, setIsOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const { data, isLoading } = useGetAutocomplete(
    { q: debouncedQuery },
    { query: { queryKey: getGetAutocompleteQueryKey({ q: debouncedQuery }), enabled: debouncedQuery.length > 1 } }
  );

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) {
      setLocation(`/search?q=${encodeURIComponent(query.trim())}`);
      setIsOpen(false);
      setQuery("");
    }
  };

  const handleSelect = (entityType: string, slug: string) => {
    setLocation(getEntityRouteFromParts(entityType, slug));
    setIsOpen(false);
    setQuery("");
  };

  const suggestions = data?.suggestions || [];

  return (
    <div ref={wrapperRef} className="relative w-full max-w-md">
      <form onSubmit={handleSubmit} className="relative" role="search" aria-label="Site search">
        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
          <Search className="h-4 w-4 text-[#505a5f]" aria-hidden="true" />
        </div>
        <input
          type="search"
          aria-label="Search people, organisations and APPGs"
          className="block w-full sm:min-w-[14rem] pl-10 pr-3 py-2 border-2 border-[#0b0c0c] rounded-[2px] leading-5 bg-white text-[#0b0c0c] placeholder-[#505a5f] sm:text-sm"
          placeholder="Search people, orgs, APPGs…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
        />
        {isLoading && debouncedQuery.length > 1 && (
          <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          </div>
        )}
      </form>

      {isOpen && debouncedQuery.length > 1 && (
        <div className="absolute mt-1 w-full bg-white text-[#0b0c0c] shadow-lg rounded-md border border-[#0a3f9e] overflow-hidden z-50">
          {suggestions.length > 0 ? (
            <ul className="max-h-96 overflow-y-auto py-1">
              {suggestions.map((item, i) => (
                <li key={i}>
                  <button
                    onClick={() => handleSelect(item.entityType, item.slug)}
                    className="w-full text-left px-4 py-3 hover:bg-muted focus:bg-muted focus:outline-none transition-colors"
                  >
                    <div className="flex justify-between items-start">
                      <span className="font-medium text-foreground">{item.label}</span>
                      <span className="text-xs font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-600 uppercase tracking-wider">
                        {item.subtitle === "Individual donor" ? "Person · Individual donor" : item.subtitle === "Named in ministers' gifts or hospitality" ? "Named giver" : formatEntityTypeLabel(item.entityType)}
                      </span>
                    </div>
                    {item.subtitle && item.subtitle !== "Individual donor" && (
                      <p className="text-xs text-muted-foreground mt-1 truncate">{item.subtitle}</p>
                    )}
                  </button>
                </li>
              ))}
              <li>
                <button
                  onClick={handleSubmit}
                  className="w-full text-left px-4 py-3 bg-slate-50 hover:bg-slate-100 text-primary text-sm font-medium border-t border-border focus:outline-none"
                >
                  View all results for "{debouncedQuery}"
                </button>
              </li>
            </ul>
          ) : !isLoading ? (
            <div className="px-4 py-4 text-sm text-muted-foreground text-center">
              No matches for "{debouncedQuery}". Try different terms.
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
