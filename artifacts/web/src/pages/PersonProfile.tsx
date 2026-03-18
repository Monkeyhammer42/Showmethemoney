import * as React from "react";
import { useParams, Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
  useGetPersonBySlug,
  getGetPersonBySlugQueryKey,
} from "@workspace/api-client-react";
import {
  Container,
  ProfileHeader,
  TimelineList,
  EmptyState,
  Card,
  Badge,
} from "@/components/shared";
import { formatPersonSubtitle, formatMoney } from "@/lib/format";
import { Loader2, AlertCircle, CalendarClock } from "lucide-react";
import { getRecordRoute } from "@/lib/routes";
import { InfluenceTree } from "@/components/InfluenceTree";

export default function PersonProfile() {
  const params = useParams();
  const slug = params.slug || "";

  const {
    data: person,
    isLoading,
    isError,
  } = useGetPersonBySlug(slug, {
    query: {
      queryKey: getGetPersonBySlugQueryKey(slug),
      enabled: slug.length > 0,
    },
  });

  const { data: insights } = useQuery({
    queryKey: ["person-insights", slug],
    queryFn: async () => {
      const res = await fetch(
        `/api/people/${encodeURIComponent(slug)}/insights`,
      );
      if (res.status === 404) return null;
      if (!res.ok)
        throw new Error(await res.text().catch(() => res.statusText));
      return res.json() as Promise<{
        totalDonationAmount: string;
        topDonors: Array<{
          organisationId: number;
          organisationName: string;
          organisationSlug: string;
          donationCount: number;
          totalAmount: string;
        }>;
        biggestDonations: Array<{
          recordId: number;
          title: string;
          amount: string;
          date: string | null;
          organisationName: string | null;
          organisationSlug: string | null;
          sourceName: string;
        }>;
      }>;
    },
    enabled: slug.length > 0,
    staleTime: 5 * 60 * 1000,
  });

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

  const subtitle = formatPersonSubtitle(
    person.party,
    person.chamber,
    person.constituency,
  );
  const stats = [
    { label: "Total Records", value: person.summaryStats.totalRecords },
    { label: "Donations", value: person.summaryStats.totalDonations },
    { label: "Interests", value: person.summaryStats.totalInterests },
    { label: "Travel", value: person.summaryStats.totalTravel },
  ];

  return (
    <>
      <ProfileHeader title={person.name} subtitle={subtitle} stats={stats} />

      <Container className="pb-24">
        {insights && insights.topDonors.length > 0 && (
          <InfluenceTree
            root={{
              id: person.id,
              name: person.name,
              slug: person.slug,
              type: "person",
            }}
            title="Donation links from organisations"
            children={insights.topDonors.map((d) => ({
              id: d.organisationId,
              name: d.organisationName,
              slug: d.organisationSlug,
              type: "organisation" as const,
              relationLabel: `${d.donationCount} donation${d.donationCount === 1 ? "" : "s"}`,
              amount: d.totalAmount,
            }))}
          />
        )}

        {insights && insights.biggestDonations.length > 0 && (
          <Card className="p-5 mb-10">
            <div className="flex items-center justify-between">
              <div className="text-sm font-medium text-foreground">
                Largest donations (sample)
              </div>
              <Badge variant="neutral">Donations</Badge>
            </div>
            <ul className="mt-3 space-y-2">
              {insights.biggestDonations.map((d) => (
                <li
                  key={d.recordId}
                  className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                >
                  <div className="min-w-0">
                    <Link
                      href={getRecordRoute(d.recordId)}
                      className="text-sm font-medium text-foreground hover:text-primary hover:underline"
                    >
                      {d.title}
                    </Link>
                    <div className="text-xs text-muted-foreground">
                      {d.organisationName
                        ? `Donor: ${d.organisationName} · `
                        : ""}
                      Source: {d.sourceName}
                    </div>
                  </div>
                  <div className="text-sm font-semibold text-emerald-700">
                    {formatMoney(d.amount)}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        )}

        <div className="flex items-center justify-between mb-8 pb-4 border-b border-border">
          <h2 className="text-2xl font-serif font-bold text-foreground flex items-center gap-2">
            <CalendarClock className="w-6 h-6 text-primary" /> Record Timeline
          </h2>
          <span className="text-sm font-medium text-muted-foreground">
            Sorted chronologically
          </span>
        </div>

        <TimelineList records={person.records} />
      </Container>
    </>
  );
}
