import * as React from "react";
import { OlderRegisterEntries } from "@/components/OlderRegisterEntries";
import { ProfileSummary, CrossCheckLine } from "@/components/ProfileSummary";
import { MoneyGlance } from "@/components/MoneyGlance";
import { CombinedPages } from "@/components/CombinedPages";
import { useParams, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { EntityEventsTimeline, DownloadRecordsCsv } from "@/components/EntityEventsTimeline";
import { DataFreshness } from "@/components/DataFreshness";
import { Container, ProfileHeader, TimelineList, EmptyState, Card, Badge } from "@/components/shared";
import { DateRangeFilter, useUrlDateRange, inDateRange, isRangeActive, presetForPanels } from "@/components/DateRangeFilter";
import { Link } from "wouter";
import {
  Loader2,
  AlertCircle,
  CalendarClock,
  SlidersHorizontal,
  MapPin,
  FileText,
  FileCheck,
  Network,
  ExternalLink,
  Building2,
} from "lucide-react";
import { formatMoney, extractAmountFromText, formatDate, shortDate } from "@/lib/format";
import {
  splitFinancialTotals,
  countRecordsByFlow,
} from "@/lib/profile-financials";
import { getPersonRoute, getCouncilRoute, getLocalPlanningDetailRoute } from "@/lib/routes";
import ExplainDataPanel from "@/components/ExplainDataPanel";
import { ReportIssueSubjectSetter } from "@/contexts/ReportIssueContext";
import { ProfileEgoGraph } from "@/components/ProfileEgoGraph";
import { ProfileCollapsibleSection } from "@/components/ProfileCollapsibleSection";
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
  sector: string | null;
  companiesHouseId: string | null;
  /** Present when API runs current @workspace/db (includes CH snapshot). */
  companyProfile?: {
    companyNumber: string;
    chUrl: string;
    cacheHit: boolean;
    fetchedAt: string | null;
    summary: {
      companyName: string | null;
      companyStatus: string | null;
      companyType: string | null;
      dateOfCreation: string | null;
      jurisdiction: string | null;
      sicCodes: string[];
      registeredOfficeAddress: string | null;
    };
    officers: Array<{
      name: string;
      officerRole: string;
      appointedOn: string | null;
      resignedOn: string | null;
      possibleMatches?: PossibleMatch[];
    }>;
    pscs: Array<{
      name: string;
      notifiedOn: string | null;
      ceasedOn: string | null;
      possibleMatches?: PossibleMatch[];
    }>;
  } | null;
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
      parliamentMemberId?: number | null;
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
    personId?: number | null;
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

type PossibleMatch = { personName: string; personSlug: string; matchMethod: string; status: "confirmed" | "unconfirmed" };

/** People whose name matches a Companies House officer — labelled as inferred unless an admin confirmed it. */
function PossibleMatches({ matches }: { matches?: PossibleMatch[] }) {
  if (!matches || matches.length === 0) return null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
      {matches.map((m) => (
        <span key={m.personSlug} className="inline-flex items-center gap-1">
          <Badge
            variant={m.status === "confirmed" ? "success" : "warning"}
            title={
              m.status === "confirmed"
                ? "A reviewer checked this link against other records"
                : "Matched on name only. Companies House does not identify MPs, so this may be a different person with the same name."
            }
          >
            {m.status === "confirmed" ? "Confirmed by reviewer" : "Inferred — name match only"}
          </Badge>
          <span className="text-muted-foreground">possibly</span>
          <Link href={getPersonRoute(m.personSlug)} className="text-primary hover:underline">
            {m.personName}
          </Link>
        </span>
      ))}
    </div>
  );
}

export default function OrganisationProfile() {
  const params = useParams();
  const slug = params.slug || "";
  const [recordTypeFilter, setRecordTypeFilter] = React.useState<"all" | "donation" | "interest" | "travel" | "other">("all");
  const [dateRange, setDateRange] = useUrlDateRange();
  const timeWindowFilter = presetForPanels(dateRange);

  const { data: organisation, isLoading, isError } = useQuery({
    queryKey: ["organisation", slug],
    queryFn: () => fetchOrganisationBySlug(slug),
    enabled: slug.length > 0,
  });
  // A page folded into another page: move to the combined page's address.
  const [, navigate] = useLocation();
  React.useEffect(() => {
    if (organisation?.slug && organisation.slug !== slug) navigate(`/organisation/${organisation.slug}`, { replace: true });
  }, [organisation?.slug, slug, navigate]);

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


  const { data: parliamentOrg } = useQuery({
    queryKey: ["organisation-parliament", slug],
    queryFn: async () => {
      const res = await fetch(`/api/organisations/${encodeURIComponent(slug)}/parliament`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return res.json() as Promise<{
        configuredCount: number;
        members: Array<{
          personId: number;
          personName: string;
          personSlug: string;
          parliamentMemberId: number;
          summary: {
            displayName?: string;
            party?: string | null;
            house?: string | null;
            constituency?: string | null;
            webUrl?: string | null;
          } | null;
          activity: {
            presence: {
              votesSampleCount: number;
              ayeCount: number;
              noCount: number;
              tellerCount: number;
              contributionsSampleCount: number;
              interventionsSampleCount: number;
              questionsSampleCount: number;
              statementsSampleCount: number;
            };
            votes: Array<{ id: number; date: string | null; title: string; voted: string; linkUrl: string | null }>;
            writtenQuestions: Array<{
              id: number;
              heading: string | null;
              uin: string | null;
              questionText?: string | null;
              answerText?: string | null;
              linkUrl: string | null;
            }>;
            contributions: Array<{
              debateId: number | null;
              debateTitle: string | null;
              contributionText?: string | null;
              linkUrl: string | null;
            }>;
            edms: Array<{ id: number; number: string | null; title: string | null; linkUrl: string | null }>;
          };
        }>;
      }>;
    },
    enabled: slug.length > 0,
    staleTime: 30 * 60 * 1000,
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
      return inDateRange(r.date, dateRange, false);
    });
  }, [organisation, recordTypeFilter, dateRange]);

  const undatedHiddenCount = React.useMemo(() => {
    if (!organisation || !isRangeActive(dateRange)) return 0;
    return organisation.records.filter((r) => !r.date).length;
  }, [organisation, dateRange]);

  const organisationNameForMentions = organisation?.name?.trim().toLowerCase() ?? "";
  const parliamentMentions = React.useMemo(() => {
    if (!parliamentOrg?.members?.length) return [];
    if (!organisationNameForMentions) return [];

    const mentions: Array<{
      memberKey: string;
      memberName: string;
      type: "question" | "contribution";
      label: string;
      linkUrl: string | null;
    }> = [];

    for (const member of parliamentOrg.members) {
      const memberName = member.summary?.displayName ?? member.personName;
      const memberKey = `${member.personId}-${member.parliamentMemberId}`;
      for (const q of member.activity.writtenQuestions) {
        const haystack = [q.heading, q.questionText, q.answerText].filter(Boolean).join(" ").toLowerCase();
        if (haystack.includes(organisationNameForMentions)) {
          mentions.push({
            memberKey,
            memberName,
            type: "question",
            label: q.heading || q.uin || "Written question",
            linkUrl: q.linkUrl,
          });
        }
      }
      for (const c of member.activity.contributions) {
        const haystack = [c.debateTitle, c.contributionText].filter(Boolean).join(" ").toLowerCase();
        if (haystack.includes(organisationNameForMentions)) {
          mentions.push({
            memberKey,
            memberName,
            type: "contribution",
            label: c.debateTitle || "Debate contribution",
            linkUrl: c.linkUrl,
          });
        }
      }
    }

    return mentions.slice(0, 12);
  }, [parliamentOrg, organisationNameForMentions]);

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
          description={`No organisation found for "${slug}". Check the URL or search from the homepage.`}
        />
      </Container>
    );
  }

  const isDonor = organisation.orgType === "Individual donor";
  const subtitle =
    [isDonor
      ? "Person · Individual donor: someone the Electoral Commission lists as giving money. This page holds what they gave, not a profile of them."
      : organisation.orgType === "Named in ministers' gifts or hospitality"
        ? "Named in ministers' gifts or hospitality: this page is made from the name written in those records. The records do not say whether this is a person or an organisation, and the page is not matched to any other page."
        : organisation.orgType && `Type: ${organisation.orgType}`, organisation.sector && `Sector: ${organisation.sector}`]
      .filter(Boolean)
      .join(" · ") || null;

  const chCompanyNo = organisation.companiesHouseId?.trim().replace(/\s+/g, "") ?? "";
  const chRegisterUrlFallback = chCompanyNo
    ? `https://find-and-update.company-information.service.gov.uk/company/${encodeURIComponent(chCompanyNo)}`
    : "";

  const profileTags = [
    ...(chCompanyNo ? ["Company"] : []),
  ];

  const flow = splitFinancialTotals(organisation.records, "organisation");
  const totalFinancialAmount = flow.total.primary + flow.total.secondary;
  // Worked out over every record on the server. Contracts are kept apart from donations:
  // a contract is payment for work, not a gift.
  const totals = (organisation as any).amountTotals as
    | { donations: number; publicFunds?: number; contractsHeld: number; contractsAwarded: number; allRecordsListed: boolean }
    | undefined;
  const contractsHeld = totals?.contractsHeld ?? 0;
  const contractsAwarded = totals?.contractsAwarded ?? 0;
  const otherMoney = flow.interest.primary + flow.interest.secondary + flow.travel.primary + flow.travel.secondary;
  const donationCount = countRecordsByFlow(organisation.records, "donation", "organisation");
  const interestCount = countRecordsByFlow(organisation.records, "interest", "organisation");
  const travelCount = countRecordsByFlow(organisation.records, "travel", "organisation");

  const stats = [
    { label: "All records", value: organisation.summaryStats.totalRecords },
    { label: "Donations reported to the Electoral Commission", value: donationCount.primary + donationCount.secondary },
    { label: isDonor ? "Declarations naming them" : "Declarations naming it", value: interestCount.primary + interestCount.secondary },
    { label: "Travel records", value: travelCount.primary + travelCount.secondary },
    ...(totals
      ? [
          ...(totals.donations > 0 ? [{ label: "Donations: amounts stated", value: formatMoney(totals.donations.toFixed(2)) }] : []),
          ...((totals.publicFunds ?? 0) > 0
            ? [{ label: "Public funding (not donations)", value: formatMoney(totals.publicFunds!.toFixed(2)) }]
            : []),
          ...(otherMoney > 0 && totals.allRecordsListed ? [{ label: "Declared gifts, payments and travel: amounts stated", value: formatMoney(otherMoney.toFixed(2)) }] : []),
        ]
      : totalFinancialAmount > 0
        ? [{ label: "Total of amounts stated", value: formatMoney(totalFinancialAmount.toFixed(2)) }]
        : []),
    ...(contractsHeld > 0 ? [{ label: "Public contracts it holds: values stated", value: formatMoney(contractsHeld.toFixed(2)) }] : []),
    ...(contractsAwarded > 0 ? [{ label: "Public contracts it awarded: values stated", value: formatMoney(contractsAwarded.toFixed(2)) }] : []),
  ];

  return (
    <>
      <ReportIssueSubjectSetter subjectType="organisation" subjectId={organisation.id} />
      <ProfileHeader
        title={organisation.name}
        subtitle={subtitle}
        stats={stats}
        tags={profileTags.length > 0 ? profileTags : undefined}
      />
      <CrossCheckLine type="organisation" slug={organisation.slug} />
      <CombinedPages slug={organisation.slug} name={organisation.name} />
      <MoneyGlance type="organisation" slug={organisation.slug} />
      <ProfileSummary type="organisation" slug={organisation.slug} />
      <Container className="pb-24">
        <div className="sticky top-16 z-20 mb-6 rounded-2xl border border-border/70 bg-background/90 p-2 backdrop-blur flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <a href="#connections" className="rounded-full border border-border px-3 py-1.5 font-medium text-muted-foreground hover:text-foreground hover:border-primary/40">Connections</a>
            <a href="#context" className="rounded-full border border-border px-3 py-1.5 font-medium text-muted-foreground hover:text-foreground hover:border-primary/40">Context</a>
            <a href="#analysis" className="rounded-full border border-border px-3 py-1.5 font-medium text-muted-foreground hover:text-foreground hover:border-primary/40">Analysis</a>
            <a href="#records" className="rounded-full border border-border px-3 py-1.5 font-medium text-muted-foreground hover:text-foreground hover:border-primary/40">Records</a>
            {chCompanyNo && (
              <a
                href="#companies-house"
                className="rounded-full border border-border px-3 py-1.5 font-medium text-muted-foreground hover:text-foreground hover:border-primary/40"
              >
                Companies House
              </a>
            )}
            {parliamentOrg && parliamentOrg.configuredCount > 0 && (
              <a href="#parliament" className="rounded-full border border-border px-3 py-1.5 font-medium text-muted-foreground hover:text-foreground hover:border-primary/40">Parliament.uk</a>
            )}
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
              payload={{
                entityType: "organisation",
                slug: organisation.slug,
                id: organisation.id,
                label: organisation.name,
              }}
              defaultName={organisation.name}
            />
          </div>
        </div>

        <div className="mb-10">
          <AnnotationsSection entityType="organisation" entityId={organisation.id} />
        </div>

        {chCompanyNo && (
          <section id="companies-house" className="scroll-mt-28 mb-10">
            <ProfileCollapsibleSection
              title="Companies House"
              subtitle="UK company register snapshot and officers when available."
              defaultOpen
            >
            {!organisation.companyProfile ? (
              <Card className="p-5 sm:p-6 border-primary/20">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                      <Building2 className="h-5 w-5" aria-hidden />
                    </div>
                    <div>
                      <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
                        This organisation has a UK company number. Open the official register for full filings. If officers and PSCs don’t appear here, restart the API
                        after updating <code className="text-xs bg-muted px-1 rounded">@workspace/db</code> so the profile includes the Companies House snapshot.
                      </p>
                      <div className="mt-3 rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-sm font-mono text-foreground">
                        Company no. {chCompanyNo}
                      </div>
                    </div>
                  </div>
                  <a
                    href={chRegisterUrlFallback}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline shrink-0"
                  >
                    Open on Companies House <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </Card>
            ) : (
            <Card className="p-5 sm:p-6 border-primary/20">
              <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                    <Building2 className="h-5 w-5" aria-hidden />
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
                      UK company register snapshot linked to this organisation. Officers and PSCs are from our ingest; open the official register for the latest filing.
                    </p>
                  </div>
                </div>
                <a
                  href={organisation.companyProfile.chUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline shrink-0"
                >
                  Open on Companies House <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>

              <div className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-sm font-mono text-foreground mb-4">
                Company no. {organisation.companyProfile.companyNumber}
                {organisation.companyProfile.cacheHit && organisation.companyProfile.fetchedAt && (
                  <span className="ml-2 text-xs font-sans text-muted-foreground">
                    Profile cached {formatDate(organisation.companyProfile.fetchedAt)}
                  </span>
                )}
                {!organisation.companyProfile.cacheHit && (
                  <span className="ml-2 text-xs font-sans text-muted-foreground">No profile JSON in cache yet — officers/PSCs may still appear below.</span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6 text-sm">
                {organisation.companyProfile.summary.companyName && (
                  <div>
                    <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Registered name</div>
                    <div className="text-foreground mt-0.5">{organisation.companyProfile.summary.companyName}</div>
                  </div>
                )}
                {organisation.companyProfile.summary.companyStatus && (
                  <div>
                    <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Status</div>
                    <div className="text-foreground mt-0.5">{organisation.companyProfile.summary.companyStatus}</div>
                  </div>
                )}
                {organisation.companyProfile.summary.companyType && (
                  <div>
                    <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Type</div>
                    <div className="text-foreground mt-0.5">{organisation.companyProfile.summary.companyType}</div>
                  </div>
                )}
                {organisation.companyProfile.summary.dateOfCreation && (
                  <div>
                    <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Incorporated</div>
                    <div className="text-foreground mt-0.5">{organisation.companyProfile.summary.dateOfCreation}</div>
                  </div>
                )}
                {organisation.companyProfile.summary.jurisdiction && (
                  <div>
                    <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Jurisdiction</div>
                    <div className="text-foreground mt-0.5">{organisation.companyProfile.summary.jurisdiction}</div>
                  </div>
                )}
                {organisation.companyProfile.summary.registeredOfficeAddress && (
                  <div className="md:col-span-2">
                    <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Registered office</div>
                    <div className="text-foreground mt-0.5">{organisation.companyProfile.summary.registeredOfficeAddress}</div>
                  </div>
                )}
                {organisation.companyProfile.summary.sicCodes.length > 0 && (
                  <div className="md:col-span-2">
                    <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">SIC</div>
                    <div className="text-foreground mt-0.5">{organisation.companyProfile.summary.sicCodes.join(" · ")}</div>
                  </div>
                )}
              </div>

              {organisation.companyProfile.officers.length > 0 && (
                <div className="mb-6">
                  <h3 className="text-sm font-semibold text-foreground mb-2">Officers (sample)</h3>
                  <ul className="divide-y divide-border/60 rounded-lg border border-border/60 overflow-hidden">
                    {organisation.companyProfile.officers.map((o, i) => (
                      <li key={`${o.name}-${i}`} className="px-3 py-2 text-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 bg-background/50">
                        <span className="min-w-0">
                          <span className="font-medium text-foreground">{o.name}</span>
                          <PossibleMatches matches={o.possibleMatches} />
                        </span>
                        <span className="text-muted-foreground">
                          {o.officerRole}
                          {o.appointedOn && ` · from ${o.appointedOn}`}
                          {o.resignedOn && ` · resigned ${o.resignedOn}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {organisation.companyProfile.pscs.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-foreground mb-2">Persons with significant control (sample)</h3>
                  <ul className="divide-y divide-border/60 rounded-lg border border-border/60 overflow-hidden">
                    {organisation.companyProfile.pscs.map((p, i) => (
                      <li key={`${p.name}-${i}`} className="px-3 py-2 text-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 bg-background/50">
                        <span className="min-w-0">
                          <span className="font-medium text-foreground">{p.name}</span>
                          <PossibleMatches matches={p.possibleMatches} />
                        </span>
                        <span className="text-muted-foreground">
                          {p.notifiedOn && `Notified ${p.notifiedOn}`}
                          {p.ceasedOn && ` · ceased ${p.ceasedOn}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
            )}
            </ProfileCollapsibleSection>
          </section>
        )}

        <section id="connections" className="scroll-mt-28">
        <ProfileCollapsibleSection
          title="Connections"
          subtitle="The links of this organisation, then the total of the amounts stated in its records."
          defaultOpen
          contentClassName="space-y-6"
        >
        <ProfileEgoGraph
          entityType="organisation"
          entityId={organisation.id}
          name={organisation.name}
          slug={organisation.slug}
        />
        {organisation.donationInsights && (
          <>
          <p className="text-sm text-muted-foreground">These boxes add up the amounts written in the records listed under Records further down this page. Records with no stated amount are not counted.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-10">
            <Card className="p-5">
              <div className="text-sm font-bold text-foreground">Donations it made: amounts stated</div>
              <div className="mt-2 space-y-1.5">
                <div className="flex justify-between gap-2 text-sm">
                  <span className="text-muted-foreground">To a person with a page here</span>
                  <span className="font-semibold tabular-nums text-foreground">{formatMoney(flow.donation.primary.toFixed(2))}</span>
                </div>
                <div className="flex justify-between gap-2 text-sm">
                  <span className="text-muted-foreground">To others (for example a party)</span>
                  <span className="font-semibold tabular-nums text-foreground">{formatMoney(flow.donation.secondary.toFixed(2))}</span>
                </div>
              </div>
              <div className="mt-2 text-xs text-muted-foreground">Electoral Commission and other ingested donation records.</div>
            </Card>

            <Card className="p-5">
              <div className="text-sm font-bold text-foreground">Declarations naming it: amounts stated</div>
              <div className="mt-2 space-y-1.5">
                <div className="flex justify-between gap-2 text-sm">
                  <span className="text-muted-foreground">To a person with a page here</span>
                  <span className="font-semibold tabular-nums text-foreground">{formatMoney(flow.interest.primary.toFixed(2))}</span>
                </div>
                <div className="flex justify-between gap-2 text-sm">
                  <span className="text-muted-foreground">Person not matched to a page here</span>
                  <span className="font-semibold tabular-nums text-foreground">{formatMoney(flow.interest.secondary.toFixed(2))}</span>
                </div>
              </div>
              <div className="mt-2 text-xs text-muted-foreground">Register of interests with amounts (including extracted from text).</div>
            </Card>

            <Card className="p-5">
              <div className="text-sm font-bold text-foreground">Travel it paid for: amounts stated</div>
              <div className="mt-2 space-y-1.5">
                <div className="flex justify-between gap-2 text-sm">
                  <span className="text-muted-foreground">To a person with a page here</span>
                  <span className="font-semibold tabular-nums text-foreground">{formatMoney(flow.travel.primary.toFixed(2))}</span>
                </div>
                <div className="flex justify-between gap-2 text-sm">
                  <span className="text-muted-foreground">Person not matched to a page here</span>
                  <span className="font-semibold tabular-nums text-foreground">{formatMoney(flow.travel.secondary.toFixed(2))}</span>
                </div>
              </div>
              <div className="mt-2 text-xs text-muted-foreground">Sponsored travel and hospitality.</div>
            </Card>

            {totalFinancialAmount > 0 && (
              <Card className="p-5">
                <div className="text-sm font-bold text-foreground">All of these together</div>
                <div className="mt-2 space-y-1.5">
                  <div className="flex justify-between gap-2 text-sm">
                    <span className="text-muted-foreground">To a person with a page here</span>
                    <span className="font-semibold tabular-nums text-foreground">{formatMoney(flow.total.primary.toFixed(2))}</span>
                  </div>
                  <div className="flex justify-between gap-2 text-sm">
                    <span className="text-muted-foreground">Other side not matched</span>
                    <span className="font-semibold tabular-nums text-foreground">{formatMoney(flow.total.secondary.toFixed(2))}</span>
                  </div>
                </div>
                <div className="mt-2 text-xs text-muted-foreground">Donations + interests + travel combined.</div>
              </Card>
            )}

            <Card className="p-5 lg:col-span-2">
              <div className="flex items-center justify-between">
                <div className="text-sm font-medium text-foreground">People who received donations (A–Z)</div>
                <Badge variant="neutral">Donations</Badge>
              </div>
              {organisation.donationInsights.topRecipients.length === 0 ? (
                <div className="mt-3 text-sm text-muted-foreground">No donation recipients found yet.</div>
              ) : (
                <ul className="mt-3 space-y-2 max-h-80 overflow-y-auto pr-2">
                  {organisation.donationInsights.topRecipients.map((r) => (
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
          </>
        )}
        </ProfileCollapsibleSection>
        </section>

        {parliamentOrg && parliamentOrg.configuredCount > 0 && (
          <section id="parliament" className="scroll-mt-28 mb-10">
            <ProfileCollapsibleSection
              title="Parliament activity"
              subtitle="Live signals for members linked to this organisation in our data."
              defaultOpen
            >
            <Card className="p-5 sm:p-6 border-primary/25 bg-gradient-to-br from-primary/5 to-background">
              <p className="text-sm text-muted-foreground mb-4">
                Live voting, questions, and contribution signals for members linked to this organisation in our records.
              </p>
              <div className="mb-4 rounded-lg border border-border/60 bg-background/70 p-3">
                <div className="text-xs font-semibold text-foreground">Mentions of {organisation.name} in sampled activity</div>
                {parliamentMentions.length === 0 ? (
                  <div className="mt-1 text-xs text-muted-foreground">
                    No direct mention found in this sampled set. This is a partial window, not full parliamentary history.
                  </div>
                ) : (
                  <ul className="mt-2 space-y-1">
                    {parliamentMentions.map((mention, i) => (
                      <li key={`${mention.memberKey}-${mention.type}-${i}`} className="text-xs text-foreground">
                        <span className="font-medium">{mention.memberName}</span>
                        {" · "}
                        {mention.type === "question" ? "Question" : "Contribution"}
                        {" · "}
                        {mention.linkUrl ? (
                          <a href={mention.linkUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                            {mention.label}
                          </a>
                        ) : (
                          mention.label
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="space-y-4">
                {parliamentOrg.members.map((m) => (
                  <div key={`${m.personId}-${m.parliamentMemberId}`} className="rounded-xl border border-border/70 p-4 bg-muted/20">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <Link href={getPersonRoute(m.personSlug)} className="text-base font-semibold text-primary hover:underline">
                          {m.summary?.displayName ?? m.personName}
                        </Link>
                        <div className="text-xs text-muted-foreground mt-1">
                          {[m.summary?.party, m.summary?.house, m.summary?.constituency].filter(Boolean).join(" · ")}
                        </div>
                      </div>
                      {m.summary?.webUrl && (
                        <a href={m.summary.webUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
                          Parliament profile <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
                      <div className="rounded-lg border border-border/60 p-2 bg-background">
                        <div className="text-[11px] text-muted-foreground">Votes</div>
                        <div className="text-sm font-semibold text-foreground">{m.activity.presence.votesSampleCount}</div>
                      </div>
                      <div className="rounded-lg border border-border/60 p-2 bg-background">
                        <div className="text-[11px] text-muted-foreground">Aye / No / Teller</div>
                        <div className="text-sm font-semibold text-foreground">
                          {m.activity.presence.ayeCount} / {m.activity.presence.noCount} / {m.activity.presence.tellerCount}
                        </div>
                      </div>
                      <div className="rounded-lg border border-border/60 p-2 bg-background">
                        <div className="text-[11px] text-muted-foreground">Contributions</div>
                        <div className="text-sm font-semibold text-foreground">{m.activity.presence.contributionsSampleCount}</div>
                      </div>
                      <div className="rounded-lg border border-border/60 p-2 bg-background">
                        <div className="text-[11px] text-muted-foreground">Questions</div>
                        <div className="text-sm font-semibold text-foreground">{m.activity.presence.questionsSampleCount}</div>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-1 lg:grid-cols-3 gap-3">
                      <div>
                        <h3 className="text-xs font-semibold text-foreground mb-1">Recent votes</h3>
                        <ul className="space-y-1">
                          {m.activity.votes.map((v) => (
                            <li key={v.id} className="text-xs text-foreground">
                              {v.date ? shortDate(v.date) : "Unknown"} · {v.voted}
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <h3 className="text-xs font-semibold text-foreground mb-1">Written questions</h3>
                        <ul className="space-y-1">
                          {m.activity.writtenQuestions.map((q) => (
                            <li key={q.id} className="text-xs text-foreground">
                              {q.heading || `UIN ${q.uin ?? q.id}`}
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <h3 className="text-xs font-semibold text-foreground mb-1">Contributions</h3>
                        <ul className="space-y-1">
                          {m.activity.contributions.map((c, i) => (
                            <li key={`${c.debateId ?? "d"}-${i}`} className="text-xs text-foreground">
                              {c.debateTitle ?? "Debate contribution"}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
            </ProfileCollapsibleSection>
          </section>
        )}

        <section id="context" className="scroll-mt-28">
        <ProfileCollapsibleSection
          title="Contracts, planning & signals"
          subtitle="Government contracts, planning links, and comparative absence signals when available."
          defaultOpen
          contentClassName="space-y-6"
        >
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
        </ProfileCollapsibleSection>
        </section>

        <section id="analysis" className="scroll-mt-28">
        <ProfileCollapsibleSection
          title="Patterns, charts & timeline"
          subtitle="Filters apply to patterns and timeline analysis below."
          defaultOpen
          contentClassName="space-y-10"
        >
        <div className="rounded-2xl border-2 border-primary/20 bg-gradient-to-br from-primary/8 via-background to-amber-50/30 dark:to-amber-950/10 p-6 sm:p-8 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-md">
              <SlidersHorizontal className="h-6 w-6" aria-hidden />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-lg sm:text-xl font-bold font-serif text-foreground leading-tight">
                Shared filters
              </h3>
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
            <DateRangeFilter value={dateRange} onChange={setDateRange} idPrefix="org-dates" />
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
        </ProfileCollapsibleSection>
        </section>

        <section id="records" className="scroll-mt-28">
        <ProfileCollapsibleSection
          title="Timeline: events and records"
          subtitle="Dated company events, then every published record (donations given or received, interests, travel), newest first. Open any row for detail and source links."
          defaultOpen
          contentClassName="space-y-6"
        >
        <EntityEventsTimeline entityType="organisation" slug={slug} range={dateRange} />
        {undatedHiddenCount > 0 && (
          <p className="text-xs text-muted-foreground" role="status">
            {undatedHiddenCount} undated record{undatedHiddenCount === 1 ? " is" : "s are"} hidden while a date range is set (date not publicly available).
          </p>
        )}
        <TimelineList records={filteredTimelineRecords} />

        <div className="flex flex-wrap items-center gap-4">
          <DownloadRecordsCsv entityType="organisation" slug={slug} />
          <span className="text-sm text-muted-foreground">Every published record on this page, with source links. Opens in Excel or Google Sheets.</span>
        </div>
        <DataFreshness compact only={["electoral_commission", "rmfi", "appg", "companies_house"]} />

        <ExplainDataPanel
          sources={organisation.records.map((r) => ({
            id: r.sourceId,
            name: r.sourceName,
          }))}
          note="These records are derived from structured data linked back to public source documents."
        />
        </ProfileCollapsibleSection>
        </section>
        <OlderRegisterEntries type="organisation" slug={slug} />
      </Container>
    </>
  );
}
