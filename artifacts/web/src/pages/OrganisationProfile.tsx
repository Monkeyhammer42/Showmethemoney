import * as React from "react";
import { useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Container, ProfileHeader, TimelineList, EmptyState, Card, Badge } from "@/components/shared";
import { Link } from "wouter";
import { Loader2, AlertCircle, CalendarClock } from "lucide-react";
import { formatMoney } from "@/lib/format";
import { getPersonRoute } from "@/lib/routes";
import ExplainDataPanel from "@/components/ExplainDataPanel";
import { InfluenceTree } from "@/components/InfluenceTree";
import { PatternsPanel } from "@/components/PatternsPanel";
import { TimelineAnalyticsV2 } from "@/components/TimelineAnalyticsV2";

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
      hasInterest?: boolean;
      relationLabel?: string;
        volatilityLabel?: string;
        evidenceBand?: "High" | "Medium" | "Low";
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

type OrganisationAbsenceSignalsResponse = {
  organisationId: number;
  organisationName: string;
  recordType: string;
  majorityParty: string | null;
  majorityChamber: string | null;
  peerSetCount: number;
  observedCount: number;
  missingPeople: Array<{
    personId: number;
    personName: string;
    personSlug: string;
  }>;
};

async function fetchOrganisationBySlug(slug: string): Promise<OrganisationProfileResponse | null> {
  const res = await fetch(`/api/organisations/${encodeURIComponent(slug)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
  return res.json();
}

export default function OrganisationProfile() {
  const params = useParams();
  const slug = params.slug || "";
  const [recordTypeFilter, setRecordTypeFilter] = React.useState<"all" | "donation" | "interest" | "travel" | "other">("all");
  const [timeWindowFilter, setTimeWindowFilter] = React.useState<"all" | "12m" | "3y">("all");

  const { data: organisation, isLoading, isError } = useQuery({
    queryKey: ["organisation", slug],
    queryFn: () => fetchOrganisationBySlug(slug),
    enabled: slug.length > 0,
  });

  const absenceRecordType =
    recordTypeFilter === "interest"
      ? "interest"
      : recordTypeFilter === "travel"
        ? "travel"
        : recordTypeFilter === "donation"
          ? "donation"
          : "donation";

  const { data: absenceSignals } = useQuery({
    queryKey: ["absence-signals", organisation?.id, absenceRecordType],
    enabled: Boolean(organisation?.id),
    queryFn: async () => {
      const orgId = organisation!.id;
      const res = await fetch(`/api/patterns/org/${orgId}?recordType=${encodeURIComponent(absenceRecordType)}&limit=10`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return res.json() as Promise<OrganisationAbsenceSignalsResponse>;
    },
    staleTime: 5 * 60 * 1000,
  });

  const filteredTimelineRecords = React.useMemo(() => {
    if (!organisation) return [];
    const now = new Date();
    const cutoff12m = new Date(now);
    cutoff12m.setFullYear(now.getFullYear() - 1);
    const cutoff3y = new Date(now);
    cutoff3y.setFullYear(now.getFullYear() - 3);
    return organisation.records.filter((r) => {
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
  }, [organisation, recordTypeFilter, timeWindowFilter]);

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

  const subtitle = organisation.orgType ? `Type: ${organisation.orgType}` : null;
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
        {organisation.donationInsights && organisation.donationInsights.topRecipients.length > 0 && (
          <InfluenceTree
            title="Donations to people"
            root={{
              id: String(organisation.id),
              name: organisation.name,
              subtitle,
            }}
            children={organisation.donationInsights.topRecipients.slice(0, 6).map((r) => ({
              id: String(r.personId),
              name: r.personName,
              subtitle: r.relationLabel ?? (r.hasInterest ? "Donations and declared interests" : "Donations"),
              relationLabel: undefined,
              amountLabel: `${formatMoney(r.totalAmount)} · ${r.donationCount} record${r.donationCount === 1 ? "" : "s"}`,
              volatilityLabel: r.volatilityLabel ?? null,
              evidenceBand: r.evidenceBand ?? null,
              href: getPersonRoute(r.personSlug),
            }))}
          />
        )}
        {organisation.donationInsights && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-10">
            <Card className="p-5">
              <div className="text-sm text-muted-foreground">Total donated (known)</div>
              <div className="mt-1 text-2xl font-bold text-foreground">
                {formatMoney(organisation.donationInsights.totalDonatedAmount)}
              </div>
              <div className="mt-2 text-xs text-muted-foreground">Based on ingested donation records.</div>
            </Card>

            <Card className="p-5 lg:col-span-2">
              <div className="flex items-center justify-between">
                <div className="text-sm font-medium text-foreground">Top recipients</div>
                <Badge variant="neutral">Donations</Badge>
              </div>
              {organisation.donationInsights.topRecipients.length === 0 ? (
                <div className="mt-3 text-sm text-muted-foreground">No donation recipients found yet.</div>
              ) : (
                <ul className="mt-3 space-y-2">
                  {organisation.donationInsights.topRecipients.slice(0, 5).map((r) => (
                    <li key={r.personId} className="flex items-center justify-between gap-4">
                      <Link href={getPersonRoute(r.personSlug)} className="text-sm font-medium text-primary hover:underline">
                        {r.personName}
                      </Link>
                      <div className="text-sm text-muted-foreground">
                        <div>
                          <span className="font-medium">{formatMoney(r.totalAmount)}</span>{" "}
                          <span className="text-xs">({r.donationCount})</span>
                        </div>
                        <div className="text-xs text-muted-foreground mt-0.5">
                          {r.relationLabel ?? (r.hasInterest ? "Donations and declared interests" : "Donations")}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        )}

        {absenceSignals && absenceSignals.peerSetCount > 0 && (
          <Card className="p-5 mb-10 border border-dashed border-blue-200 bg-blue-50/40">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Not present in comparable records</h3>
                <p className="mt-2 text-sm text-muted-foreground">
                  Compared to {absenceSignals.majorityParty ?? "peer"} peers ({absenceSignals.majorityChamber ?? "unknown chamber"}),
                  this organisation has records for {absenceSignals.observedCount} of {absenceSignals.peerSetCount} people with{" "}
                  {absenceRecordType === "donation"
                    ? "donation-linked records"
                    : absenceRecordType === "interest"
                      ? "interest-linked records"
                      : "travel-linked records"}
                  .
                </p>
              </div>
              <Badge variant="neutral">Absence signal</Badge>
            </div>

            {absenceSignals.missingPeople.length > 0 ? (
              <>
                <div className="mt-4 text-xs font-medium text-muted-foreground">Examples of missing peer people:</div>
                <ul className="mt-2 space-y-2">
                  {absenceSignals.missingPeople.map((p) => (
                    <li key={p.personId} className="flex items-center justify-between gap-4">
                      <Link href={getPersonRoute(p.personSlug)} className="text-sm font-medium text-primary hover:underline">
                        {p.personName}
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <div className="mt-4 text-sm text-muted-foreground">No missing examples in this peer set.</div>
            )}

            <p className="mt-4 text-xs text-muted-foreground italic">
              Absence signals are frequency-based descriptive comparisons. Absence may reflect incomplete data, reporting differences, or limited coverage.
            </p>
          </Card>
        )}

        <PatternsPanel
          entityType="organisation"
          entityId={organisation.id}
          recordTypeFilter={recordTypeFilter}
          timeWindowFilter={timeWindowFilter}
        />

        <div className="flex items-center justify-between mb-8 pb-4 border-b border-border">
          <h2 className="text-2xl font-serif font-bold text-foreground flex items-center gap-2">
            <CalendarClock className="w-6 h-6 text-primary" /> Public funds & related records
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
          entityType="organisation"
          entityId={organisation.id}
          recordTypeFilter={recordTypeFilter}
          timeWindowFilter={timeWindowFilter}
        />

        <TimelineList records={filteredTimelineRecords} />

        <ExplainDataPanel
          sources={organisation.records.map((r) => ({
            id: r.sourceId,
            name: r.sourceName,
          }))}
          note="These records are derived from structured data linked back to public source documents."
        />
      </Container>
    </>
  );
}
