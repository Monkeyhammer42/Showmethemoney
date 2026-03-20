import * as React from "react";
import { useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Container, ProfileHeader, TimelineList, EmptyState, Card, Badge } from "@/components/shared";
import { Link } from "wouter";
import { Loader2, AlertCircle, CalendarClock, SlidersHorizontal, MapPin, FileText, Network } from "lucide-react";
import { formatMoney, extractAmountFromText, formatDate } from "@/lib/format";
import { getPersonRoute, getCouncilRoute, getLocalPlanningDetailRoute, getGraphExplorerExploreRoute } from "@/lib/routes";
import ExplainDataPanel from "@/components/ExplainDataPanel";
import { InfluenceTree } from "@/components/InfluenceTree";
import { SaveInvestigationButton } from "@/components/SaveInvestigationButton";
import { WatchlistButton } from "@/components/WatchlistButton";
import { AnnotationsSection } from "@/components/AnnotationsSection";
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
    interestDescription?: string | null;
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

  const { data: planningData } = useQuery({
    queryKey: ["organisation-planning", slug],
    queryFn: async () => {
      const res = await fetch(`/api/organisations/${encodeURIComponent(slug)}/planning`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return res.json() as Promise<{
        organisation: { slug: string; name: string };
        applications: Array<{
          id: number;
          reference: string | null;
          title: string | null;
          status: string | null;
          councilSlug: string;
          councilName: string;
        }>;
      }>;
    },
    enabled: slug.length > 0,
    staleTime: 5 * 60 * 1000,
  });

  const { data: centrality } = useQuery({
    queryKey: ["organisation-centrality", slug],
    queryFn: async () => {
      const res = await fetch(`/api/organisations/${encodeURIComponent(slug)}/centrality`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return res.json() as Promise<{ highlyConnected: boolean }>;
    },
    enabled: slug.length > 0,
    staleTime: 10 * 60 * 1000,
  });

  const { data: contractsData } = useQuery({
    queryKey: ["organisation-contracts", slug],
    queryFn: async () => {
      const res = await fetch(`/api/organisations/${encodeURIComponent(slug)}/contracts`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return res.json() as Promise<{
        contracts: Array<{
          id: number;
          title: string;
          value: string | null;
          awardingBody: string | null;
          awardDate: string | null;
          sourceUrl: string | null;
        }>;
      }>;
    },
    enabled: slug.length > 0,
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

  // Split totals from records (donations + interests + travel with amounts, including extracted from description)
  const { totalDonationAmount, totalInterestAmount, totalTravelAmount, totalFinancialAmount } = organisation.records.reduce(
    (acc, r) => {
      const amt = r.amount ?? (r.interestDescription ? extractAmountFromText(r.interestDescription) : null);
      if (!amt) return acc;
      const n = parseFloat(String(amt).replace(/[^0-9.-]+/g, ""));
      if (!Number.isFinite(n)) return acc;
      if (r.recordType === "donation") acc.totalDonationAmount += n;
      else if (r.recordType === "interest") acc.totalInterestAmount += n;
      else if (r.recordType === "travel") acc.totalTravelAmount += n;
      acc.totalFinancialAmount += n;
      return acc;
    },
    { totalDonationAmount: 0, totalInterestAmount: 0, totalTravelAmount: 0, totalFinancialAmount: 0 }
  );

  const stats = [
    { label: "Total Records", value: organisation.summaryStats.totalRecords },
    { label: "Donations", value: organisation.summaryStats.totalDonations },
    { label: "Interests", value: organisation.summaryStats.totalInterests },
    { label: "Travel", value: organisation.summaryStats.totalTravel },
    ...(totalFinancialAmount > 0 ? [{ label: "Total financial (known)", value: formatMoney(totalFinancialAmount.toFixed(2)) }] : []),
  ];

  return (
    <>
      <ProfileHeader
        title={organisation.name}
        subtitle={subtitle}
        stats={stats}
        tags={centrality?.highlyConnected ? ["Highly connected"] : undefined}
      />
      <Container className="pb-24">
        <div className="sticky top-16 z-20 mb-6 rounded-2xl border border-border/70 bg-background/90 p-2 backdrop-blur">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <a href="#connections" className="rounded-full border border-border px-3 py-1.5 font-medium text-muted-foreground hover:text-foreground hover:border-primary/40">Connections</a>
            <a href="#context" className="rounded-full border border-border px-3 py-1.5 font-medium text-muted-foreground hover:text-foreground hover:border-primary/40">Context</a>
            <a href="#analysis" className="rounded-full border border-border px-3 py-1.5 font-medium text-muted-foreground hover:text-foreground hover:border-primary/40">Analysis</a>
            <a href="#records" className="rounded-full border border-border px-3 py-1.5 font-medium text-muted-foreground hover:text-foreground hover:border-primary/40">Records</a>
          </div>
          <div className="flex items-center gap-2">
            <WatchlistButton
              entityType="organisation"
              entityId={organisation.id}
              slug={organisation.slug}
              name={organisation.name}
            />
            <SaveInvestigationButton
              type="entity"
              payload={{ entityType: "organisation", slug: organisation.slug }}
              defaultName={organisation.name}
            />
          </div>
        </div>

        <div className="mb-10">
          <AnnotationsSection entityType="organisation" entityId={organisation.id} />
        </div>

        <section id="connections" className="scroll-mt-28">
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

        <Link
          href={getGraphExplorerExploreRoute("organisation", organisation.id, organisation.name, organisation.slug)}
          className="inline-flex items-center gap-2 mt-6 px-4 py-2.5 rounded-xl border-2 border-primary/30 bg-primary/5 text-sm font-semibold text-primary hover:bg-primary/10 hover:border-primary/50 transition-colors"
        >
          <Network className="h-4 w-4" />
          Explore their network
        </Link>
        {organisation.donationInsights && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-10">
            <Card className="p-5">
              <div className="text-sm text-muted-foreground">Total donated (known)</div>
              <div className="mt-1 text-2xl font-bold text-foreground">{formatMoney(totalDonationAmount.toFixed(2))}</div>
              <div className="mt-2 text-xs text-muted-foreground">From ingested donation records.</div>
            </Card>

            <Card className="p-5">
              <div className="text-sm text-muted-foreground">Total interests (known)</div>
              <div className="mt-1 text-2xl font-bold text-foreground">{formatMoney(totalInterestAmount.toFixed(2))}</div>
              <div className="mt-2 text-xs text-muted-foreground">From registered interests with amounts (including extracted).</div>
            </Card>

            <Card className="p-5">
              <div className="text-sm text-muted-foreground">Total travel (known)</div>
              <div className="mt-1 text-2xl font-bold text-foreground">{formatMoney(totalTravelAmount.toFixed(2))}</div>
              <div className="mt-2 text-xs text-muted-foreground">From sponsored travel and hospitality.</div>
            </Card>

            {totalFinancialAmount > 0 && (
              <Card className="p-5">
                <div className="text-sm text-muted-foreground">Total financial (known)</div>
                <div className="mt-1 text-2xl font-bold text-foreground">{formatMoney(totalFinancialAmount.toFixed(2))}</div>
                <div className="mt-2 text-xs text-muted-foreground">Donations + interests + travel combined.</div>
              </Card>
            )}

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
        </section>

        <section id="context" className="scroll-mt-28">
        {contractsData && contractsData.contracts && contractsData.contracts.length > 0 && (
          <Card className="p-5 mb-10">
            <div className="flex items-center gap-2 mb-4">
              <FileCheck className="h-5 w-5 text-primary" aria-hidden />
              <h2 className="text-lg font-semibold text-foreground">Government contracts</h2>
            </div>
            <p className="text-sm text-muted-foreground mb-4">
              National government contracts awarded to this organisation. Sourced from Contracts Finder and other public registers.
            </p>
            <ul className="space-y-3">
              {contractsData.contracts.map((c) => (
                <li key={c.id} className="border-b border-border/50 pb-3 last:border-0 last:pb-0">
                  <div className="font-medium text-foreground">{c.title}</div>
                  <div className="text-sm text-muted-foreground mt-1 flex flex-wrap gap-x-4 gap-y-1">
                    {c.value && <span>{formatMoney(c.value)}</span>}
                    {c.awardingBody && <span>Awarded by: {c.awardingBody}</span>}
                    {c.awardDate && <span>{formatDate(c.awardDate)}</span>}
                  </div>
                  {c.sourceUrl && (
                    <a href={c.sourceUrl} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline mt-1 inline-block">
                      View source →
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        )}

        {planningData && planningData.applications && planningData.applications.length > 0 && (
          <Card className="p-5 mb-10">
            <div className="flex items-center gap-2 mb-4">
              <MapPin className="h-5 w-5 text-primary" aria-hidden />
              <h2 className="text-lg font-semibold text-foreground">Planning applications</h2>
            </div>
            <p className="text-sm text-muted-foreground mb-4">
              This organisation is linked to planning applications in our local council data. Open an application to see council, reference, and status.
            </p>
            <ul className="space-y-2">
              {planningData.applications.map((app) => (
                <li key={app.id} className="flex flex-wrap items-baseline gap-2">
                  <Link href={getLocalPlanningDetailRoute(app.id)} className="text-sm font-medium text-primary hover:underline inline-flex items-center gap-1.5">
                    <FileText className="h-4 w-4 shrink-0" />
                    {app.title || app.reference || `Application #${app.id}`}
                  </Link>
                  <span className="text-sm text-muted-foreground">
                    {app.reference && `${app.reference} · `}
                    <Link href={getCouncilRoute(app.councilSlug)} className="text-primary hover:underline">{app.councilName}</Link>
                    {app.status ? ` · ${app.status}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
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
        </section>

        <section id="analysis" className="scroll-mt-28">
        <div className="mb-10 rounded-2xl border-2 border-primary/20 bg-gradient-to-br from-primary/8 via-background to-amber-50/30 dark:to-amber-950/10 p-6 sm:p-8 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-md">
              <SlidersHorizontal className="h-6 w-6" aria-hidden />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-xl sm:text-2xl font-bold font-serif text-foreground leading-tight">
                Filters for patterns, charts &amp; records
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-foreground/85 max-w-3xl">
                Patterns, timeline analysis, and the list below all respect these filters. Each chart includes plain-English
                guidance so you never have to guess what “median lag” or a “cluster” means.
              </p>
            </div>
          </div>
          <div className="mt-6 flex flex-col lg:flex-row lg:flex-wrap gap-4 lg:items-center lg:justify-between pt-6 border-t border-border/60">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground w-full sm:w-auto sm:mr-1">
                Record type
              </span>
              {(["all", "donation", "interest", "travel", "other"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setRecordTypeFilter(t)}
                  className={
                    "px-3 py-1.5 rounded-full border-2 text-xs font-semibold transition-all " +
                    (recordTypeFilter === t
                      ? "bg-primary text-primary-foreground border-primary shadow-sm"
                      : "bg-card text-foreground border-border hover:border-primary/40")
                  }
                >
                  {t === "all"
                    ? "All types"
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
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground w-full sm:w-auto sm:mr-1">
                Time window
              </span>
              {(["all", "12m", "3y"] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setTimeWindowFilter(w)}
                  className={
                    "px-3 py-1.5 rounded-full border-2 text-xs font-semibold transition-all " +
                    (timeWindowFilter === w
                      ? "bg-primary text-primary-foreground border-primary shadow-sm"
                      : "bg-card text-foreground border-border hover:border-primary/40")
                  }
                >
                  {w === "all" ? "All time" : w === "12m" ? "Last 12 months" : "Last 3 years"}
                </button>
              ))}
            </div>
          </div>
        </div>

        <PatternsPanel
          entityType="organisation"
          entityId={organisation.id}
          recordTypeFilter={recordTypeFilter}
          timeWindowFilter={timeWindowFilter}
        />

        <TimelineAnalyticsV2
          entityType="organisation"
          entityId={organisation.id}
          recordTypeFilter={recordTypeFilter}
          timeWindowFilter={timeWindowFilter}
        />
        </section>

        <section id="records" className="scroll-mt-28">
        <div className="flex items-center gap-2 mb-4 mt-12">
          <CalendarClock className="w-6 h-6 text-primary" />
          <h2 className="text-2xl font-serif font-bold text-foreground">Public funds &amp; related records</h2>
        </div>
        <p className="text-sm text-muted-foreground mb-6 max-w-3xl leading-relaxed">
          Chronological list of disclosures involving this organisation. Open any row for detail and source links.
        </p>

        <TimelineList records={filteredTimelineRecords} />

        <ExplainDataPanel
          sources={organisation.records.map((r) => ({
            id: r.sourceId,
            name: r.sourceName,
          }))}
          note="These records are derived from structured data linked back to public source documents."
        />
        </section>
      </Container>
    </>
  );
}
