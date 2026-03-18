import * as React from "react";
import { useParams, Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
  Container,
  ProfileHeader,
  TimelineList,
  EmptyState,
  Card,
  Badge,
} from "@/components/shared";
import { Loader2, AlertCircle, CalendarClock } from "lucide-react";
import { formatMoney } from "@/lib/format";
import { getPersonRoute } from "@/lib/routes";
import { InfluenceTree } from "@/components/InfluenceTree";

type OrganisationProfileResponse = {
  id: number;
  name: string;
  slug: string;
  orgType: string | null;
  summaryStats: {
    totalRecords: number;
    totalDonations: number;
    totalInterests: number;
    totalTravel: number;
  };
  donationInsights?: {
    totalDonatedAmount: string;
    topRecipients: Array<{
      personId: number;
      personName: string;
      personSlug: string;
      donationCount: number;
      totalAmount: string;
    }>;
  };
  records: Array<{
    id: number;
    title: string;
    recordType: string;
    date: string | null;
    amount: string | null;
    reviewStatus: string;
    directness: string;
    sourceId: number;
    sourceName: string;
  }>;
};

async function fetchOrganisationBySlug(
  slug: string,
): Promise<OrganisationProfileResponse | null> {
  const res = await fetch(`/api/organisations/${encodeURIComponent(slug)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
  return res.json();
}

export default function OrganisationProfile() {
  const params = useParams();
  const slug = params.slug || "";

  const {
    data: organisation,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["organisation", slug],
    queryFn: () => fetchOrganisationBySlug(slug),
    enabled: slug.length > 0,
  });

  if (isLoading) {
    return (
      <Container className="py-20 flex flex-col items-center justify-center text-muted-foreground">
        <Loader2 className="w-10 h-10 animate-spin mb-4 text-primary" />
        <p>Loading organisation...</p>
      </Container>
    );
  }

  if (isError || !organisation) {
    return (
      <Container className="py-20">
        <EmptyState
          icon={AlertCircle}
          title="Organisation not found"
          description={`We couldn't find an organisation with slug "${slug}". It may not be in our database yet.`}
        />
      </Container>
    );
  }

  const subtitle = organisation.orgType
    ? `Type: ${organisation.orgType}`
    : null;
  const stats = [
    { label: "Total Records", value: organisation.summaryStats.totalRecords },
    { label: "Donations", value: organisation.summaryStats.totalDonations },
    { label: "Interests", value: organisation.summaryStats.totalInterests },
    { label: "Travel", value: organisation.summaryStats.totalTravel },
  ];

  return (
    <>
      <ProfileHeader
        title={organisation.name}
        subtitle={subtitle}
        stats={stats}
      />
      <Container className="pb-24">
        {organisation.donationInsights &&
          organisation.donationInsights.topRecipients.length > 0 && (
            <InfluenceTree
              root={{
                id: organisation.id,
                name: organisation.name,
                slug: organisation.slug,
                type: "organisation",
              }}
              title="Donation links to people"
              children={organisation.donationInsights.topRecipients.map(
                (r) => ({
                  id: r.personId,
                  name: r.personName,
                  slug: r.personSlug,
                  type: "person" as const,
                  relationLabel: `${r.donationCount} donation${r.donationCount === 1 ? "" : "s"}`,
                  amount: r.totalAmount,
                }),
              )}
            />
          )}

        {organisation.donationInsights && (
          <Card className="p-5 mb-10">
            <div className="flex items-center justify-between">
              <div className="text-sm font-medium text-foreground">
                Donation snapshot
              </div>
              <Badge variant="neutral">Donations</Badge>
            </div>
            <div className="mt-3 flex flex-wrap items-baseline gap-4">
              <div>
                <div className="text-xs text-muted-foreground">
                  Total donated (known)
                </div>
                <div className="text-xl font-bold text-foreground">
                  {formatMoney(
                    organisation.donationInsights.totalDonatedAmount,
                  )}
                </div>
              </div>
              <div className="text-xs text-muted-foreground">
                Based on donations where this organisation is the recorded
                donor.
              </div>
            </div>
          </Card>
        )}

        <div className="flex items-center justify-between mb-8 pb-4 border-b border-border">
          <h2 className="text-2xl font-serif font-bold text-foreground flex items-center gap-2">
            <CalendarClock className="w-6 h-6 text-primary" /> Public funds &
            related records
          </h2>
          <span className="text-sm font-medium text-muted-foreground">
            Sorted chronologically
          </span>
        </div>
        <TimelineList records={organisation.records} />
      </Container>
    </>
  );
}
