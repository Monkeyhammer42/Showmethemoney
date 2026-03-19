import * as React from "react";
import { useParams } from "wouter";
import { useGetPersonBySlug, getGetPersonBySlugQueryKey } from "@workspace/api-client-react";
import { Container, ProfileHeader, TimelineList, EmptyState, Card, Badge } from "@/components/shared";
import { formatPersonSubtitle, formatMoney } from "@/lib/format";
import { Loader2, AlertCircle, CalendarClock } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { getOrganisationRoute, getRecordRoute } from "@/lib/routes";
import ExplainDataPanel from "@/components/ExplainDataPanel";
import { InfluenceTree } from "@/components/InfluenceTree";
import { PatternsPanel } from "@/components/PatternsPanel";
import { TimelineAnalyticsV2 } from "@/components/TimelineAnalyticsV2";

export default function PersonProfile() {
  const params = useParams();
  const slug = params.slug || "";
  const [recordTypeFilter, setRecordTypeFilter] = React.useState<"all" | "donation" | "interest" | "travel" | "other">("all");
  const [timeWindowFilter, setTimeWindowFilter] = React.useState<"all" | "12m" | "3y">("all");

  const { data: person, isLoading, isError } = useGetPersonBySlug(slug, {
    query: { queryKey: getGetPersonBySlugQueryKey(slug), enabled: slug.length > 0 }
  });

  const { data: insights } = useQuery({
    queryKey: ["person-insights", slug],
    queryFn: async () => {
      const res = await fetch(`/api/people/${encodeURIComponent(slug)}/insights`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return res.json() as Promise<{
        totalDonationAmount: string;
        topDonors: Array<{
          organisationId: number;
          organisationName: string;
          organisationSlug: string;
          donationCount: number;
          totalAmount: string;
          hasInterest?: boolean;
          relationLabel?: string;
          volatilityLabel?: string;
          evidenceBand?: "High" | "Medium" | "Low";
        }>;
        biggestDonations: Array<{ recordId: number; title: string; amount: string; date: string | null; organisationName: string | null; organisationSlug: string | null; sourceName: string }>;
      }>;
    },
    enabled: slug.length > 0,
    staleTime: 5 * 60 * 1000,
  });

  const filteredTimelineRecords = React.useMemo(() => {
    if (!person) return [];
    const now = new Date();
    const cutoff12m = new Date(now);
    cutoff12m.setFullYear(now.getFullYear() - 1);
    const cutoff3y = new Date(now);
    cutoff3y.setFullYear(now.getFullYear() - 3);
    return person.records.filter((r) => {
      if (recordTypeFilter !== "all") {
        if (recordTypeFilter === "other") {
          if (r.recordType === "donation" || r.recordType === "interest" || r.recordType === "travel") {
            return false;
          }
        } else if (r.recordType !== recordTypeFilter) {
          return false;
        }
      }
      if (!r.date || timeWindowFilter === "all") return true;
      const d = new Date(r.date);
      if (Number.isNaN(d.getTime())) return true;
      if (timeWindowFilter === "12m") return d >= cutoff12m;
      if (timeWindowFilter === "3y") return d >= cutoff3y;
      return true;
    });
  }, [person, recordTypeFilter, timeWindowFilter]);

  if (isLoading) {
    return (
      <Container className="py-20 flex flex-col items-center justify-center text-muted-foreground">
        <Loader2 className="w-10 h-10 animate-spin mb-4 text-primary" />
        <p>Loading profile...</p>
      </Container>
    );
  }

  if (isError || !person) {
    return (
      <Container className="py-20">
        <EmptyState 
          icon={AlertCircle}
          title="Profile not found" 
          description={`We couldn't find a record for the person slug: "${slug}". They may not be in our database.`} 
        />
      </Container>
    );
  }

  const subtitle = formatPersonSubtitle(person.party, person.chamber, person.constituency);
  
  // Calculate stats to display
  const stats = [
    { label: "Total Records", value: person.summaryStats.totalRecords },
    { label: "Donations", value: person.summaryStats.totalDonations },
    { label: "Interests", value: person.summaryStats.totalInterests },
    { label: "Travel", value: person.summaryStats.totalTravel },
  ];

  return (
    <>
      <ProfileHeader 
        title={person.name}
        subtitle={subtitle}
        stats={stats}
      />
      
      <Container className="pb-24">
        {insights && insights.topDonors.length > 0 && (
          <InfluenceTree
            title="Financial links to organisations"
            root={{
              id: String(person.id),
              name: person.name,
              subtitle: subtitle,
            }}
            children={insights.topDonors.slice(0, 6).map((d) => ({
              id: String(d.organisationId),
              name: d.organisationName,
              subtitle: d.relationLabel ?? (d.hasInterest ? "Donations and declared interests" : "Donations"),
              relationLabel: undefined,
              amountLabel: `${formatMoney(d.totalAmount)} · ${d.donationCount} record${d.donationCount === 1 ? "" : "s"}`,
              volatilityLabel: d.volatilityLabel ?? null,
              evidenceBand: d.evidenceBand ?? null,
              href: getOrganisationRoute(d.organisationSlug),
            }))}
          />
        )}

        {insights && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-10">
            <Card className="p-5">
              <div className="text-sm text-muted-foreground">Total donations (known)</div>
              <div className="mt-1 text-2xl font-bold text-foreground">{formatMoney(insights.totalDonationAmount)}</div>
              <div className="mt-2 text-xs text-muted-foreground">Based on ingested Electoral Commission records.</div>
            </Card>

            <Card className="p-5 lg:col-span-2">
              <div className="flex items-center justify-between">
                <div className="text-sm font-medium text-foreground">Top donor organisations</div>
                <Badge variant="neutral">Donations</Badge>
              </div>
              {insights.topDonors.length === 0 ? (
                <div className="mt-3 text-sm text-muted-foreground">No donation-linked organisations found yet.</div>
              ) : (
                <ul className="mt-3 space-y-2">
                  {insights.topDonors.slice(0, 5).map((d) => (
                    <li key={d.organisationId} className="flex items-center justify-between gap-4">
                      <Link href={getOrganisationRoute(d.organisationSlug)} className="text-sm font-medium text-primary hover:underline">
                        {d.organisationName}
                      </Link>
                      <div className="text-sm text-muted-foreground">
                        <div>
                          <span className="font-medium">{formatMoney(d.totalAmount)}</span>{" "}
                          <span className="text-xs">({d.donationCount})</span>
                        </div>
                        <div className="text-xs text-muted-foreground mt-0.5">
                          {d.relationLabel ?? (d.hasInterest ? "Donations and declared interests" : "Donations")}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        )}

        {insights && insights.biggestDonations.length > 0 && (
          <Card className="p-5 mb-10">
            <div className="text-sm font-medium text-foreground">Largest donations (sample)</div>
            <ul className="mt-3 space-y-2">
              {insights.biggestDonations.map((d) => (
                <li key={d.recordId} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div className="min-w-0">
                    <Link href={getRecordRoute(d.recordId)} className="text-sm font-medium text-foreground hover:text-primary hover:underline">
                      {d.title}
                    </Link>
                    <div className="text-xs text-muted-foreground">
                      {d.organisationName ? `Donor: ${d.organisationName} · ` : ""}Source: {d.sourceName}
                    </div>
                  </div>
                  <div className="text-sm font-semibold text-emerald-700">{formatMoney(d.amount)}</div>
                </li>
              ))}
            </ul>
          </Card>
        )}

        <PatternsPanel
          entityType="person"
          entityId={person.id}
          recordTypeFilter={recordTypeFilter}
          timeWindowFilter={timeWindowFilter}
        />

        <div className="flex items-center justify-between mb-8 pb-4 border-b border-border">
          <h2 className="text-2xl font-serif font-bold text-foreground flex items-center gap-2">
            <CalendarClock className="w-6 h-6 text-primary" /> Record Timeline
          </h2>
          <div className="flex flex-col items-end gap-2">
            <span className="text-sm font-medium text-muted-foreground">Sorted chronologically</span>
            <div className="flex flex-wrap gap-2 justify-end">
              <div className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <span className="font-semibold">Type:</span>
                {(["all", "donation", "interest", "travel", "other"] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => setRecordTypeFilter(t)}
                    className={
                      "px-2 py-0.5 rounded-full border text-xs transition-colors " +
                      (recordTypeFilter === t
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background text-foreground border-border")
                    }
                  >
                    {t === "all"
                      ? "All"
                      : t === "donation"
                      ? "Donations"
                      : t === "interest"
                      ? "Interests"
                      : t === "travel"
                      ? "Travel"
                      : "Other"}
                  </button>
                ))}
              </div>
              <div className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <span className="font-semibold">Window:</span>
                {(["all", "12m", "3y"] as const).map((w) => (
                  <button
                    key={w}
                    onClick={() => setTimeWindowFilter(w)}
                    className={
                      "px-2 py-0.5 rounded-full border text-xs transition-colors " +
                      (timeWindowFilter === w
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background text-foreground border-border")
                    }
                  >
                    {w === "all" ? "All time" : w === "12m" ? "Last 12 months" : "Last 3 years"}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <TimelineAnalyticsV2
          entityType="person"
          entityId={person.id}
          recordTypeFilter={recordTypeFilter}
          timeWindowFilter={timeWindowFilter}
        />

        <TimelineList records={filteredTimelineRecords} />

        <ExplainDataPanel
          sources={person.records.map((r) => ({
            id: r.sourceId,
            name: r.sourceName,
          }))}
          note="This timeline is built from structured records derived from public source documents."
        />
      </Container>
    </>
  );
}
