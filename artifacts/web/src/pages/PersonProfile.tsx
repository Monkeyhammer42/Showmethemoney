import * as React from "react";
import { useParams } from "wouter";
import { useGetPersonBySlug, getGetPersonBySlugQueryKey } from "@workspace/api-client-react";
import { Container, ProfileHeader, TimelineList, EmptyState, Card, Badge } from "@/components/shared";
import { formatPersonSubtitle, formatPersonSubtitleWithLocal, formatMoney, extractAmountFromText } from "@/lib/format";
import {
  splitFinancialTotals,
  countRecordsByFlow,
  formatSplitCount,
} from "@/lib/profile-financials";
import { Loader2, AlertCircle, CalendarClock, SlidersHorizontal, MapPin, Users, Network, ExternalLink } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { getOrganisationRoute, getRecordRoute, getCouncilRoute, getGraphExplorerExploreRoute } from "@/lib/routes";
import ExplainDataPanel from "@/components/ExplainDataPanel";
import { ProfileEgoGraph } from "@/components/ProfileEgoGraph";
import { ProfileCollapsibleSection } from "@/components/ProfileCollapsibleSection";
import { SaveInvestigationButton } from "@/components/SaveInvestigationButton";
import { WatchlistButton } from "@/components/WatchlistButton";
import { AnnotationsSection } from "@/components/AnnotationsSection";
import { PatternsPanel } from "@/components/PatternsPanel";
import { TimelineAnalyticsV2 } from "@/components/TimelineAnalyticsV2";
import { ReportIssueSubjectSetter } from "@/contexts/ReportIssueContext";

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
          recordCount?: number;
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

  const { data: centrality } = useQuery({
    queryKey: ["person-centrality", slug],
    queryFn: async () => {
      const res = await fetch(`/api/people/${encodeURIComponent(slug)}/centrality`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return res.json() as Promise<{ highlyConnected: boolean }>;
    },
    enabled: slug.length > 0,
    staleTime: 10 * 60 * 1000,
  });

  const { data: parliament, isLoading: parliamentLoading } = useQuery({
    queryKey: ["person-parliament", slug],
    queryFn: async () => {
      const res = await fetch(`/api/people/${encodeURIComponent(slug)}/parliament`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return res.json() as Promise<
        | { configured: false }
        | {
            configured: true;
            unavailable?: boolean;
            parliamentMemberId?: number;
            displayName?: string;
            party?: string | null;
            house?: string | null;
            constituency?: string | null;
            membershipFrom?: string | null;
            membershipEnd?: string | null;
            isCurrentMember?: boolean;
            thumbnailUrl?: string | null;
            portraitUrl?: string | null;
            webUrl?: string | null;
            biography?: string | null;
            contacts?: Array<{ type: string; text: string }>;
            activity?: {
              synopsis?: string | null;
              presence?: {
                votesSampleCount?: number;
                ayeCount?: number;
                noCount?: number;
                tellerCount?: number;
                contributionsSampleCount?: number;
                interventionsSampleCount?: number;
                questionsSampleCount?: number;
                statementsSampleCount?: number;
                mostRecentVoteDate?: string | null;
                mostRecentContributionDate?: string | null;
              };
              votes?: Array<{
                id: number;
                date?: string | null;
                title: string;
                divisionNumber?: number | null;
                numberInFavour?: number | null;
                numberAgainst?: number | null;
                voted: "Aye" | "No" | "Teller" | "Unknown";
                linkUrl?: string | null;
              }>;
              writtenQuestions?: Array<{
                id: number;
                uin?: string | null;
                heading?: string | null;
                dateTabled?: string | null;
                dateAnswered?: string | null;
                answeringBody?: string | null;
                questionText?: string | null;
                answerText?: string | null;
                linkUrl?: string | null;
              }>;
              contributions?: Array<{
                debateId?: number | null;
                debateTitle?: string | null;
                sittingDate?: string | null;
                section?: string | null;
                house?: string | null;
                speechCount: number;
                questionCount: number;
                interventionCount: number;
                statementsCount: number;
                totalContributions: number;
                linkUrl?: string | null;
              }>;
              edms?: Array<{
                id: number;
                number?: string | null;
                title?: string | null;
                dateTabled?: string | null;
                sponsorsCount: number;
                linkUrl?: string | null;
              }>;
            };
          }
      >;
    },
    enabled: slug.length > 0,
    staleTime: 60 * 60 * 1000,
  });

  const { data: localMemberships, isPending: localMembershipsPending } = useQuery({
    queryKey: ["person-local-memberships", slug],
    queryFn: async () => {
      const res = await fetch(`/api/people/${encodeURIComponent(slug)}/local-memberships`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return res.json() as Promise<{
        councils: Array<{ councilId: number; councilSlug: string; councilName: string; role: string | null; party: string | null; wardName: string | null; wardSlug: string | null }>;
        committees: Array<{ committeeId: number; committeeName: string; committeeSlug: string; councilId: number; councilSlug: string; councilName: string; role: string | null }>;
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
          description={`No person found for "${slug}". Check the URL or search from the homepage.`} 
        />
      </Container>
    );
  }

  const hasNationalRole = Boolean(person.chamber || person.constituency);
  const hasLocalRole = Boolean(
    (localMemberships?.councils?.length ?? 0) > 0 || (localMemberships?.committees?.length ?? 0) > 0,
  );
  const subtitle =
    localMemberships?.councils?.length
      ? formatPersonSubtitleWithLocal(
          person.party,
          person.chamber,
          person.constituency,
          localMemberships.councils,
        )
      : formatPersonSubtitle(person.party, person.chamber, person.constituency);
  const showOneConnectedGraph = hasNationalRole && hasLocalRole;

  const parliamentMemberId = person.parliamentMemberId ?? null;
  const parliamentConfigured = !!parliament && "configured" in parliament && parliament.configured;
  const parliamentActivity = parliamentConfigured ? parliament.activity : undefined;
  const parliamentSynopsis = (parliamentActivity?.synopsis ?? "").replace(/<[^>]*>/g, "").trim();

  const flow = splitFinancialTotals(person.records, "person");
  const totalFinancialAmount = flow.total.primary + flow.total.secondary;
  const donationCount = countRecordsByFlow(person.records, "donation", "person");
  const interestCount = countRecordsByFlow(person.records, "interest", "person");
  const travelCount = countRecordsByFlow(person.records, "travel", "person");

  const stats = [
    { label: "Total Records", value: person.summaryStats.totalRecords },
    {
      label: "Donations (rec. · other)",
      value: formatSplitCount(donationCount.primary, donationCount.secondary),
    },
    {
      label: "Interests (rec. · other)",
      value: formatSplitCount(interestCount.primary, interestCount.secondary),
    },
    {
      label: "Travel (rec. · other)",
      value: formatSplitCount(travelCount.primary, travelCount.secondary),
    },
    ...(totalFinancialAmount > 0
      ? [{ label: "Total financial (known)", value: formatMoney(totalFinancialAmount.toFixed(2)) }]
      : []),
  ];

  return (
    <>
      <ReportIssueSubjectSetter subjectType="person" subjectId={person.id} />
      <ProfileHeader
        title={person.name}
        subtitle={subtitle}
        stats={stats}
        tags={centrality?.highlyConnected ? ["Highly connected"] : undefined}
      />

      {showOneConnectedGraph && (
        <Container className="-mt-4 mb-6">
          <div className="rounded-2xl border-2 border-primary/25 bg-gradient-to-r from-primary/10 via-primary/5 to-transparent p-5 shadow-sm">
            <div className="flex items-start gap-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/20 text-primary">
                <Network className="h-5 w-5" aria-hidden />
              </div>
              <div>
                <h2 className="text-base font-semibold text-foreground">One connected graph</h2>
                <p className="mt-1 text-sm text-muted-foreground leading-relaxed">
                  Councillors and MPs can be the same person. When we&apos;ve linked them, you&apos;ll see national and local roles on the same profile—so influence from Westminster to your council is visible in one place.
                </p>
              </div>
            </div>
          </div>
        </Container>
      )}
      
      <Container className="pb-24">
        <div className="sticky top-16 z-20 mb-6 rounded-2xl border border-border/70 bg-background/90 p-2 backdrop-blur flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <a href="#connections" className="rounded-full border border-border px-3 py-1.5 font-medium text-muted-foreground hover:text-foreground hover:border-primary/40">Local</a>
            <a href="#context" className="rounded-full border border-border px-3 py-1.5 font-medium text-muted-foreground hover:text-foreground hover:border-primary/40">Context</a>
            <a href="#analysis" className="rounded-full border border-border px-3 py-1.5 font-medium text-muted-foreground hover:text-foreground hover:border-primary/40">Analysis</a>
            <a href="#records" className="rounded-full border border-border px-3 py-1.5 font-medium text-muted-foreground hover:text-foreground hover:border-primary/40">Records</a>
            {parliamentMemberId != null && (
              <a href="#parliament" className="rounded-full border border-border px-3 py-1.5 font-medium text-muted-foreground hover:text-foreground hover:border-primary/40">
                Parliament.uk
              </a>
            )}
          </div>
          <div className="flex items-center gap-2">
            <WatchlistButton
              entityType="person"
              entityId={person.id}
              slug={person.slug}
              name={person.name}
            />
            <SaveInvestigationButton
              type="entity"
              payload={{ entityType: "person", slug: person.slug, id: person.id, label: person.name }}
              defaultName={person.name}
            />
          </div>
        </div>

        <div className="mb-10">
          <AnnotationsSection entityType="person" entityId={person.id} />
        </div>

        {parliamentMemberId != null && (
          <section id="parliament" className="scroll-mt-28">
            <ProfileCollapsibleSection
              title="UK Parliament (live)"
              subtitle="Official biography, voting, and activity from parliament.uk when linked."
              defaultOpen
            >
            <Card className="p-5 sm:p-6 border-primary/25 bg-gradient-to-br from-primary/5 to-background">
              <p className="text-sm text-muted-foreground mb-4 max-w-3xl">
                Official biography, contact points, and portrait from{" "}
                <a
                  href="https://members-api.parliament.uk/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline inline-flex items-center gap-1"
                >
                  members.parliament.uk <ExternalLink className="h-3.5 w-3.5" />
                </a>
                . Our person record may use a different display name than the MP linked by biography ID.
              </p>

              {parliamentLoading && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading Parliament data…
                </div>
              )}

              {!parliamentLoading && parliamentConfigured && "unavailable" in parliament && parliament.unavailable && (
                <p className="text-sm text-muted-foreground">
                  Parliament&apos;s API did not return data for biography ID {parliamentMemberId}. Try again later or check the ID in your database.
                </p>
              )}

              {!parliamentLoading &&
                parliamentConfigured &&
                "displayName" in parliament &&
                parliament.displayName && (
                  <div className="flex flex-col sm:flex-row gap-6">
                    {(parliament.thumbnailUrl || parliament.portraitUrl) && (
                      <div className="shrink-0">
                        <img
                          src={parliament.thumbnailUrl ?? parliament.portraitUrl ?? ""}
                          alt=""
                          className="w-32 h-40 object-cover rounded-lg border border-border shadow-sm bg-muted"
                        />
                      </div>
                    )}
                    <div className="min-w-0 flex-1 space-y-3">
                      <div>
                        <div className="text-xl font-semibold text-foreground">{parliament.displayName}</div>
                        <div className="text-sm text-muted-foreground mt-1">
                          {[parliament.party, parliament.house, parliament.constituency].filter(Boolean).join(" · ")}
                        </div>
                        {(parliament.membershipFrom || parliament.membershipEnd) && (
                          <div className="text-xs text-muted-foreground mt-2">
                            {parliament.membershipFrom && (
                              <span>From {new Date(parliament.membershipFrom).toLocaleDateString("en-GB")}</span>
                            )}
                            {parliament.membershipEnd && (
                              <span className="ml-2">To {new Date(parliament.membershipEnd).toLocaleDateString("en-GB")}</span>
                            )}
                          </div>
                        )}
                      </div>
                      {(parliamentSynopsis || parliament.biography) && (
                        <p className="text-sm leading-relaxed text-foreground/90 whitespace-pre-wrap">
                          {parliamentSynopsis || parliament.biography}
                        </p>
                      )}

                      {parliamentActivity?.presence && (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <div className="rounded-lg border border-border/60 p-2 bg-muted/20">
                            <div className="text-[11px] text-muted-foreground">Votes (sample)</div>
                            <div className="text-sm font-semibold text-foreground">{parliamentActivity.presence.votesSampleCount ?? 0}</div>
                          </div>
                          <div className="rounded-lg border border-border/60 p-2 bg-muted/20">
                            <div className="text-[11px] text-muted-foreground">Aye / No / Teller</div>
                            <div className="text-sm font-semibold text-foreground">
                              {parliamentActivity.presence.ayeCount ?? 0} / {parliamentActivity.presence.noCount ?? 0} / {parliamentActivity.presence.tellerCount ?? 0}
                            </div>
                          </div>
                          <div className="rounded-lg border border-border/60 p-2 bg-muted/20">
                            <div className="text-[11px] text-muted-foreground">Contributions</div>
                            <div className="text-sm font-semibold text-foreground">{parliamentActivity.presence.contributionsSampleCount ?? 0}</div>
                          </div>
                          <div className="rounded-lg border border-border/60 p-2 bg-muted/20">
                            <div className="text-[11px] text-muted-foreground">Interventions</div>
                            <div className="text-sm font-semibold text-foreground">{parliamentActivity.presence.interventionsSampleCount ?? 0}</div>
                          </div>
                        </div>
                      )}

                      {parliamentActivity?.votes && parliamentActivity.votes.length > 0 && (
                        <div className="space-y-2">
                          <h3 className="text-sm font-medium text-foreground">Recent votes</h3>
                          <ul className="space-y-2">
                            {parliamentActivity.votes.slice(0, 5).map((v) => (
                              <li key={v.id} className="rounded-lg border border-border/60 p-3 bg-muted/20">
                                <div className="text-xs text-muted-foreground">
                                  {v.date ? new Date(v.date).toLocaleDateString("en-GB") : "Unknown date"} · {v.voted}
                                  {v.divisionNumber != null ? ` · Division #${v.divisionNumber}` : ""}
                                </div>
                                <div className="text-sm text-foreground mt-1">{v.title}</div>
                                {v.linkUrl && (
                                  <a href={v.linkUrl} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline">
                                    View vote source <ExternalLink className="h-3 w-3" />
                                  </a>
                                )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {parliamentActivity?.writtenQuestions && parliamentActivity.writtenQuestions.length > 0 && (
                        <div className="space-y-2">
                          <h3 className="text-sm font-medium text-foreground">Written questions</h3>
                          <ul className="space-y-2">
                            {parliamentActivity.writtenQuestions.slice(0, 4).map((q) => (
                              <li key={q.id} className="rounded-lg border border-border/60 p-3 bg-muted/20">
                                <div className="text-xs text-muted-foreground">
                                  {q.dateTabled ? `Tabled ${new Date(q.dateTabled).toLocaleDateString("en-GB")}` : "Tabled date unknown"}
                                  {q.answeringBody ? ` · ${q.answeringBody}` : ""}
                                  {q.uin ? ` · UIN ${q.uin}` : ""}
                                </div>
                                <div className="text-sm text-foreground mt-1">{q.heading || q.questionText || "Written question"}</div>
                                {q.linkUrl && (
                                  <a href={q.linkUrl} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline">
                                    Open question and answer <ExternalLink className="h-3 w-3" />
                                  </a>
                                )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {parliamentActivity?.contributions && parliamentActivity.contributions.length > 0 && (
                        <div className="space-y-2">
                          <h3 className="text-sm font-medium text-foreground">Statements and contributions</h3>
                          <ul className="space-y-2">
                            {parliamentActivity.contributions.slice(0, 4).map((c, idx) => (
                              <li key={`${c.debateId ?? "debate"}-${idx}`} className="rounded-lg border border-border/60 p-3 bg-muted/20">
                                <div className="text-xs text-muted-foreground">
                                  {c.sittingDate ? new Date(c.sittingDate).toLocaleDateString("en-GB") : "Unknown date"}
                                  {c.house ? ` · ${c.house}` : ""}
                                  {c.section ? ` · ${c.section}` : ""}
                                </div>
                                <div className="text-sm text-foreground mt-1">{c.debateTitle ?? "Debate contribution"}</div>
                                <div className="text-xs text-muted-foreground mt-1">
                                  Total: {c.totalContributions} · Speeches: {c.speechCount} · Questions: {c.questionCount} · Interventions: {c.interventionCount}
                                </div>
                                {c.linkUrl && (
                                  <a href={c.linkUrl} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline">
                                    Open Hansard source <ExternalLink className="h-3 w-3" />
                                  </a>
                                )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {parliamentActivity?.edms && parliamentActivity.edms.length > 0 && (
                        <div className="space-y-2">
                          <h3 className="text-sm font-medium text-foreground">Early Day Motions</h3>
                          <ul className="space-y-2">
                            {parliamentActivity.edms.slice(0, 3).map((e) => (
                              <li key={e.id} className="rounded-lg border border-border/60 p-3 bg-muted/20">
                                <div className="text-xs text-muted-foreground">
                                  {e.dateTabled ? new Date(e.dateTabled).toLocaleDateString("en-GB") : "Unknown date"}
                                  {e.number ? ` · EDM ${e.number}` : ""}
                                  {` · ${e.sponsorsCount} sponsor${e.sponsorsCount === 1 ? "" : "s"}`}
                                </div>
                                <div className="text-sm text-foreground mt-1">{e.title ?? "Early Day Motion"}</div>
                                {e.linkUrl && (
                                  <a href={e.linkUrl} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline">
                                    Open EDM source <ExternalLink className="h-3 w-3" />
                                  </a>
                                )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {parliament.contacts && parliament.contacts.length > 0 && (
                        <div className="space-y-2">
                          <div className="text-sm font-medium text-foreground">Contact</div>
                          <ul className="space-y-2 text-sm">
                            {parliament.contacts.map((c, i) => (
                              <li key={i} className="border border-border/60 rounded-lg p-3 bg-muted/30">
                                <div className="font-medium text-foreground">{c.type}</div>
                                <pre className="mt-1 text-xs text-muted-foreground whitespace-pre-wrap font-sans">{c.text}</pre>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {parliament.webUrl && (
                        <a
                          href={parliament.webUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
                        >
                          Open on parliament.uk <ExternalLink className="h-4 w-4" />
                        </a>
                      )}
                    </div>
                  </div>
                )}
            </Card>
            </ProfileCollapsibleSection>
          </section>
        )}

        <section id="connections" className="scroll-mt-28">
        <ProfileCollapsibleSection
          title="Local government"
          subtitle="Council and committee roles when this person is linked in our local data."
          defaultOpen
          contentClassName="space-y-6"
        >
        {localMembershipsPending ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            Loading local roles…
          </div>
        ) : localMemberships && (localMemberships.councils?.length > 0 || localMemberships.committees?.length > 0) ? (
          <Card className="p-5">
            <div className="flex items-center gap-2 mb-4">
              <MapPin className="h-5 w-5 text-primary" aria-hidden />
              <h2 className="text-lg font-semibold text-foreground">Local government</h2>
            </div>
            <p className="text-sm text-muted-foreground mb-4">
              {showOneConnectedGraph
                ? "National and local roles are linked on this profile. Influence from Westminster to your council is visible in one place."
                : "This person is linked to local councils and committees in our data. Same person record as national roles (e.g. MP)."}
            </p>
            {localMemberships.councils && localMemberships.councils.length > 0 && (
              <div className="mb-4">
                <h3 className="text-sm font-medium text-foreground mb-2 flex items-center gap-1.5">
                  <Users className="h-4 w-4" /> Council membership
                </h3>
                <ul className="space-y-2">
                  {localMemberships.councils.map((c) => (
                    <li key={c.councilId} className="flex flex-wrap items-baseline gap-2">
                      <Link href={getCouncilRoute(c.councilSlug)} className="text-sm font-medium text-primary hover:underline">
                        {c.councilName}
                      </Link>
                      <span className="text-sm text-muted-foreground">
                        {[c.role, c.wardName, c.party].filter(Boolean).join(" · ") || "Member"}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {localMemberships.committees && localMemberships.committees.length > 0 && (
              <div>
                <h3 className="text-sm font-medium text-foreground mb-2">Committee roles</h3>
                <ul className="space-y-2">
                  {localMemberships.committees.map((cm) => (
                    <li key={`${cm.councilId}-${cm.committeeId}`} className="flex flex-wrap items-baseline gap-2">
                      <Link href={getCouncilRoute(cm.councilSlug)} className="text-sm font-medium text-primary hover:underline">
                        {cm.councilName}
                      </Link>
                      <span className="text-sm text-muted-foreground">
                        {cm.committeeName}{cm.role ? ` · ${cm.role}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
        ) : (
          <p className="text-sm text-muted-foreground">
            No council or committee links in our data yet. National roles, the network graph, and financial totals are in{" "}
            <a href="#context" className="text-primary font-medium hover:underline">
              Context
            </a>
            .
          </p>
        )}
        </ProfileCollapsibleSection>
        </section>

        <section id="context" className="scroll-mt-28">
        <ProfileCollapsibleSection
          title="Financial context"
          subtitle="Interactive network (same as Graph Explorer), then totals from ingested records (donations, interests, travel) and top counterparties."
          defaultOpen
          contentClassName="space-y-6"
        >
          <ProfileEgoGraph
            entityType="person"
            entityId={person.id}
            name={person.name}
            slug={person.slug}
            title="Donations and interests (network)"
            description="Explore connections from this person to organisations, APPGs, and others. Switch between graph and card tree; hover edges for amounts."
          />

          <Link
            href={getGraphExplorerExploreRoute("person", person.id, person.name, person.slug)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border-2 border-primary/30 bg-primary/5 text-sm font-semibold text-primary hover:bg-primary/10 hover:border-primary/50 transition-colors"
          >
            <Network className="h-4 w-4" />
            Explore full network in Graph Explorer
          </Link>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-10">
            <Card className="p-5">
              <div className="text-sm text-muted-foreground">Donations (known amounts)</div>
              <div className="mt-2 space-y-1.5">
                <div className="flex justify-between gap-2 text-sm">
                  <span className="text-muted-foreground">Received (linked organisation)</span>
                  <span className="font-semibold tabular-nums text-foreground">{formatMoney(flow.donation.primary.toFixed(2))}</span>
                </div>
                <div className="flex justify-between gap-2 text-sm">
                  <span className="text-muted-foreground">Other (no linked organisation)</span>
                  <span className="font-semibold tabular-nums text-foreground">{formatMoney(flow.donation.secondary.toFixed(2))}</span>
                </div>
              </div>
              <div className="mt-2 text-xs text-muted-foreground">Electoral Commission and other ingested donation records.</div>
            </Card>

            <Card className="p-5">
              <div className="text-sm text-muted-foreground">Interests (known amounts)</div>
              <div className="mt-2 space-y-1.5">
                <div className="flex justify-between gap-2 text-sm">
                  <span className="text-muted-foreground">Received (linked organisation)</span>
                  <span className="font-semibold tabular-nums text-foreground">{formatMoney(flow.interest.primary.toFixed(2))}</span>
                </div>
                <div className="flex justify-between gap-2 text-sm">
                  <span className="text-muted-foreground">Other (no linked organisation)</span>
                  <span className="font-semibold tabular-nums text-foreground">{formatMoney(flow.interest.secondary.toFixed(2))}</span>
                </div>
              </div>
              <div className="mt-2 text-xs text-muted-foreground">Register of interests with amounts (including extracted from text).</div>
            </Card>

            <Card className="p-5">
              <div className="text-sm text-muted-foreground">Travel (known amounts)</div>
              <div className="mt-2 space-y-1.5">
                <div className="flex justify-between gap-2 text-sm">
                  <span className="text-muted-foreground">Received (linked sponsor)</span>
                  <span className="font-semibold tabular-nums text-foreground">{formatMoney(flow.travel.primary.toFixed(2))}</span>
                </div>
                <div className="flex justify-between gap-2 text-sm">
                  <span className="text-muted-foreground">Other (no linked sponsor)</span>
                  <span className="font-semibold tabular-nums text-foreground">{formatMoney(flow.travel.secondary.toFixed(2))}</span>
                </div>
              </div>
              <div className="mt-2 text-xs text-muted-foreground">Sponsored travel and hospitality.</div>
            </Card>

            {totalFinancialAmount > 0 && (
              <Card className="p-5">
                <div className="text-sm text-muted-foreground">Total financial (known)</div>
                <div className="mt-2 space-y-1.5">
                  <div className="flex justify-between gap-2 text-sm">
                    <span className="text-muted-foreground">Received (linked counterparty)</span>
                    <span className="font-semibold tabular-nums text-foreground">{formatMoney(flow.total.primary.toFixed(2))}</span>
                  </div>
                  <div className="flex justify-between gap-2 text-sm">
                    <span className="text-muted-foreground">Other</span>
                    <span className="font-semibold tabular-nums text-foreground">{formatMoney(flow.total.secondary.toFixed(2))}</span>
                  </div>
                </div>
                <div className="mt-2 text-xs text-muted-foreground">Donations + interests + travel combined.</div>
              </Card>
            )}

            <Card className="p-5 lg:col-span-2">
              <div className="flex items-center justify-between">
                <div className="text-sm font-medium text-foreground">Top donor organisations</div>
                <Badge variant="neutral">Donations</Badge>
              </div>
              {!insights ? (
                <div className="mt-3 text-sm text-muted-foreground">Loading donor summary…</div>
              ) : insights.topDonors.length === 0 ? (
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
                          <span className="text-xs">({d.recordCount ?? d.donationCount} records)</span>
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

        {insights && insights.biggestDonations.length > 0 && (
          <Card className="p-5 mb-10">
            <div className="text-sm font-medium text-foreground">Largest donations and interests (sample)</div>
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
        </ProfileCollapsibleSection>
        </section>

        <section id="analysis" className="scroll-mt-28">
        <ProfileCollapsibleSection
          title="Patterns, charts & timeline"
          subtitle="Filters apply to everything in this section. Collapse when you want more vertical space."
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
                Everything below—busy-day clusters, timeline analysis (median lag, gaps, role mix), and the
                chronological list—uses <strong>the same filters</strong>. Narrow by disclosure type or time window to
                focus on what you care about. We explain each chart in plain language right on the card.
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
          entityType="person"
          entityId={person.id}
          recordTypeFilter={recordTypeFilter}
          timeWindowFilter={timeWindowFilter}
        />

        <TimelineAnalyticsV2
          entityType="person"
          entityId={person.id}
          recordTypeFilter={recordTypeFilter}
          timeWindowFilter={timeWindowFilter}
        />
        </ProfileCollapsibleSection>
        </section>

        <section id="records" className="scroll-mt-28">
        <ProfileCollapsibleSection
          title="Chronological record list"
          subtitle="Every row is a structured entry from a public source. Newest-first within your filters."
          defaultOpen
          contentClassName="space-y-6"
        >
        <TimelineList records={filteredTimelineRecords} />

        <ExplainDataPanel
          sources={person.records.map((r) => ({
            id: r.sourceId,
            name: r.sourceName,
          }))}
          note="This timeline is built from structured records derived from public source documents."
        />
        </ProfileCollapsibleSection>
        </section>
      </Container>
    </>
  );
}
