import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ExternalLink } from "lucide-react";
import { Badge, Card } from "@/components/shared";
import { overlapsDateRange, type DateRange } from "@/components/DateRangeFilter";
import { formatDate } from "@/lib/format";
import { getOrganisationRoute } from "@/lib/routes";

type Appointment = {
  matchId: number;
  companyNumber: string;
  companyName: string | null;
  organisationSlug: string | null;
  officerName: string;
  role: string;
  appointedOn: string | null;
  resignedOn: string | null;
  status: "confirmed" | "unconfirmed";
  chUrl: string;
};

/**
 * Companies House appointments where the officer's name matches this person.
 * Companies House does not identify MPs, so these are inferred unless a reviewer confirmed them.
 * Hidden entirely when there are none.
 */
export function PersonCompanyAppointmentsSection({ slug, range }: { slug: string; range: DateRange }) {
  const { data } = useQuery({
    queryKey: ["person-company-appointments", slug],
    queryFn: async () => {
      const res = await fetch(`/api/people/${encodeURIComponent(slug)}/company-appointments`);
      if (!res.ok) return { appointments: [] as Appointment[] };
      return (await res.json()) as { appointments: Appointment[] };
    },
    enabled: slug.length > 0,
    staleTime: 5 * 60 * 1000,
  });
  const all = data?.appointments ?? [];
  if (all.length === 0) return null;
  const list = all.filter((a) => overlapsDateRange(a.appointedOn, a.resignedOn, range));

  return (
    <Card className="p-5 mb-8">
      <h3 className="text-sm font-medium text-foreground">Company appointments with a matching name</h3>
      <p className="mt-1 text-xs text-muted-foreground">
        From the Companies House register. Companies House does not say whether an officer is an MP, so a matching
        name may be a different person. Items marked “Inferred” have not been checked.
      </p>
      {list.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">No appointments in this date range.</p>
      ) : (
        <ul className="mt-3 divide-y divide-border">
          {list.map((a) => (
            <li key={a.matchId} className="py-2 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1">
              <div className="min-w-0">
                <div className="text-sm font-medium text-foreground">
                  {a.organisationSlug ? (
                    <Link href={getOrganisationRoute(a.organisationSlug)} className="text-primary hover:underline">
                      {a.companyName ?? a.companyNumber}
                    </Link>
                  ) : (
                    a.companyName ?? a.companyNumber
                  )}
                  <span className="text-muted-foreground font-normal"> — {a.role}</span>
                </div>
                <div className="text-xs text-muted-foreground">
                  Listed as “{a.officerName}” · {a.appointedOn ? formatDate(a.appointedOn) : "Date not publicly available"} –{" "}
                  {a.resignedOn ? formatDate(a.resignedOn) : "present"} · Company {a.companyNumber}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {a.status === "confirmed" ? (
                  <Badge variant="success" title="A reviewer checked this link">Confirmed by reviewer</Badge>
                ) : (
                  <Badge variant="warning" title="Matched on name only — not confirmed">Inferred — name match only</Badge>
                )}
                <a
                  href={a.chUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                >
                  Source <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
