import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { formatDate } from "@/lib/format";

type Item = { group: string; label: string; lastUpdated: string | null };

export function useDataFreshness() {
  return useQuery({
    queryKey: ["data-freshness"],
    queryFn: async () => {
      const res = await fetch("/api/data-freshness");
      if (!res.ok) throw new Error(res.statusText);
      return ((await res.json()) as { sources: Item[] }).sources;
    },
    staleTime: 10 * 60 * 1000,
  });
}

/**
 * When each public source was last fetched. `only` limits the list (e.g. a person page
 * shows Parliament, interests, APPGs and Electoral Commission).
 */
export function DataFreshness({ only, compact = false }: { only?: string[]; compact?: boolean }) {
  const { data, isError } = useDataFreshness();
  if (isError || !data) return null;
  const items = only ? data.filter((d) => only.includes(d.group)) : data;
  if (items.length === 0) return null;

  if (compact) {
    return (
      <p className="text-sm">
        <span className="font-bold">Data last updated: </span>
        {items.map((d, i) => (
          <span key={d.group}>
            {i > 0 && " · "}
            {d.label} {d.lastUpdated ? formatDate(d.lastUpdated) : "not yet imported"}
          </span>
        ))}
      </p>
    );
  }

  return (
    <dl className="grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
      {items.map((d) => (
        <React.Fragment key={d.group}>
          <dt className="font-bold">{d.label}</dt>
          <dd>{d.lastUpdated ? `Last fetched ${formatDate(d.lastUpdated)}` : "Not yet imported"}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}
