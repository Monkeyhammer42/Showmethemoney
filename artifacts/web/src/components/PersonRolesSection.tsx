import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, Loader2 } from "lucide-react";
import { Badge, Card, EmptyState } from "@/components/shared";
import { overlapsDateRange, isRangeActive, type DateRange } from "@/components/DateRangeFilter";
import { formatDate } from "@/lib/format";

type Role = {
  id: number;
  roleKind: string;
  roleKindLabel: string;
  title: string;
  detail: string | null;
  house: string | null;
  startDate: string | null;
  endDate: string | null;
  current: boolean;
  directness: "direct" | "inferred";
  sourceUrl: string | null;
  sourceName: string | null;
};

const KIND_ORDER = [
  "government_post",
  "opposition_post",
  "other_post",
  "committee_membership",
  "party_affiliation",
  "house_membership",
];

function period(r: Role): string {
  const s = r.startDate ? formatDate(r.startDate) : "Start date not publicly available";
  const e = r.endDate ? formatDate(r.endDate) : "present";
  return `${s} – ${e}`;
}

/** Roles a person held (posts, committees, party, House), filtered to the chosen date range. */
export function PersonRolesSection({ slug, range }: { slug: string; range: DateRange }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["person-roles", slug],
    queryFn: async () => {
      const res = await fetch(`/api/people/${encodeURIComponent(slug)}/roles`);
      if (res.status === 404) return { roles: [] as Role[] };
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return (await res.json()) as { roles: Role[] };
    },
    enabled: slug.length > 0,
    staleTime: 5 * 60 * 1000,
  });

  const roles = (data?.roles ?? []).filter((r) => overlapsDateRange(r.startDate, r.endDate, range));
  const grouped = KIND_ORDER.map((k) => [k, roles.filter((r) => r.roleKind === k)] as const).filter(([, list]) => list.length > 0);

  return (
    <Card className="p-5 mb-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-foreground">Roles and committee memberships</h3>
        {isRangeActive(range) && (
          <Badge variant="neutral" title="Roles that overlap the selected dates">
            Filtered to selected dates
          </Badge>
        )}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        As published by UK Parliament. Each role is matched to this person by their Parliament member ID (verified).
      </p>
      {isLoading && <Loader2 className="mt-3 w-5 h-5 animate-spin text-muted-foreground" />}
      {isError && <p className="mt-3 text-sm text-red-700">Could not load roles.</p>}
      {data && roles.length === 0 && (
        <div className="mt-3">
          <EmptyState
            title={data.roles.length === 0 ? "No roles recorded" : "No roles in this date range"}
            description={
              data.roles.length === 0
                ? "No roles have been imported for this person. Roles are only available for people linked to a UK Parliament member ID."
                : "Try a wider date range."
            }
          />
        </div>
      )}
      <div className="mt-4 space-y-5">
        {grouped.map(([kind, list]) => (
          <div key={kind}>
            <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{list[0].roleKindLabel}</div>
            <ul className="mt-2 divide-y divide-border">
              {list.map((r) => (
                <li key={r.id} className="py-2 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-foreground">
                      {r.title}
                      {r.detail ? <span className="text-muted-foreground font-normal"> — {r.detail}</span> : null}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {period(r)}
                      {r.house ? ` · ${r.house}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {r.current && <Badge variant="outline">Current</Badge>}
                    {r.directness === "direct" ? (
                      <Badge variant="success" title="Matched by Parliament member ID">Verified</Badge>
                    ) : (
                      <Badge variant="warning" title="Matched by name only — not confirmed">Inferred</Badge>
                    )}
                    {r.sourceUrl && (
                      <a
                        href={r.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                        aria-label={`Original source for ${r.title}`}
                      >
                        Source <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Card>
  );
}
