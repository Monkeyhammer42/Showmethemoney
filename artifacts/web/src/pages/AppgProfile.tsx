import * as React from "react";
import { useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Container, ProfileHeader, Card, Badge, EmptyState } from "@/components/shared";
import { Loader2, AlertCircle, ExternalLink } from "lucide-react";
import { Link } from "wouter";
import { formatMoney } from "@/lib/format";
import { getOrganisationRoute, getPersonRoute } from "@/lib/routes";
import ExplainDataPanel from "@/components/ExplainDataPanel";
import { ReportIssueSubjectSetter } from "@/contexts/ReportIssueContext";
import { ProfileEgoGraph } from "@/components/ProfileEgoGraph";
import { AppgFundersOfficers } from "@/components/AppgFundersOfficers";

type AppgProfileResponse = {
  id: number;
  name: string;
  slug: string;
  purpose: string | null;
  category: string | null;
};

type AssociatedOrgsResponse = {
  appgId: number;
  appgName: string;
  organisations: Array<{
    organisationId: number;
    organisationName: string;
    organisationSlug: string;
    donationCount: number;
    interestCount: number;
    totalAmount: string;
    relationLabel: string;
    evidenceBand: "High" | "Medium" | "Low";
  }>;
};

async function fetchAppg(slug: string): Promise<AppgProfileResponse | null> {
  const res = await fetch(`/api/appgs/${encodeURIComponent(slug)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
  return res.json();
}

async function fetchAssociatedOrganisations(slug: string): Promise<AssociatedOrgsResponse | null> {
  const res = await fetch(`/api/appgs/${encodeURIComponent(slug)}/associated-organisations`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
  return res.json();
}

export default function AppgProfile() {
  const params = useParams();
  const slug = params.slug || "";
  const [expandedMemberKey, setExpandedMemberKey] = React.useState<string | null>(null);

  const { data: appg, isLoading: appgLoading, isError: appgError } = useQuery({
    queryKey: ["appg", slug],
    enabled: slug.length > 0,
    queryFn: () => fetchAppg(slug),
    staleTime: 5 * 60 * 1000,
  });

  const { data: associated, isLoading: assocLoading } = useQuery({
    queryKey: ["appg-associated-organisations", slug],
    enabled: slug.length > 0,
    queryFn: () => fetchAssociatedOrganisations(slug),
    staleTime: 5 * 60 * 1000,
  });

  const { data: parliament } = useQuery({
    queryKey: ["appg-parliament", slug],
    enabled: slug.length > 0,
    queryFn: async () => {
      const res = await fetch(`/api/appgs/${encodeURIComponent(slug)}/parliament`);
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
              questionsSampleCount: number;
            };
            votes: Array<{ id: number; date: string | null; title: string; voted: string; linkUrl: string | null }>;
            writtenQuestions: Array<{ id: number; heading: string | null; uin: string | null; linkUrl: string | null }>;
            contributions: Array<{ debateId: number | null; debateTitle: string | null; linkUrl: string | null }>;
          };
        }>;
      }>;
    },
    staleTime: 15 * 60 * 1000,
  });

  const loading = appgLoading || assocLoading;
  if (loading) {
    return (
      <Container className="py-20 flex flex-col items-center justify-center text-muted-foreground">
        <Loader2 className="w-10 h-10 animate-spin mb-4 text-primary" />
        <p>Loading APPG...</p>
      </Container>
    );
  }

  if (appgError || !appg) {
    return (
      <Container className="py-20">
        <EmptyState
          icon={AlertCircle}
          title="APPG not found"
          description={`No APPG found for "${slug}". Check the URL or search from the homepage.`}
        />
      </Container>
    );
  }

  const subtitle = [appg.category ? `Category: ${appg.category}` : null, appg.purpose ? `Purpose: ${appg.purpose}` : null]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <ReportIssueSubjectSetter subjectType="appg" subjectId={appg.id} />
      <ProfileHeader
        title={appg.name}
        subtitle={subtitle || null}
        stats={[
          {
            label: "Associated orgs (top)",
            value: associated?.organisations?.length ? associated.organisations.length : 0,
          },
        ]}
      />

      <Container className="pb-24">
        <div className="mb-10">
          <AppgFundersOfficers appgId={appg.id} name={appg.name} />
        </div>
        <div className="mb-10">
          <ProfileEgoGraph entityType="appg" entityId={appg.id} name={appg.name} slug={appg.slug} />
        </div>
        {parliament && parliament.configuredCount > 0 && (
          <Card className="p-5 mb-10 border-primary/25 bg-gradient-to-br from-primary/5 to-background">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-foreground">Parliament activity (linked officers/support members)</div>
                <div className="mt-1 text-xs text-muted-foreground">
                  Live voting, questions, and contribution signals for APPG-linked members.
                </div>
              </div>
              <Badge variant="neutral">{parliament.configuredCount} linked</Badge>
            </div>
            <div className="mt-4 space-y-3">
              {parliament.members.map((m) => (
                <div key={`${m.personId}-${m.parliamentMemberId}`} className="rounded-lg border border-border/60 p-3 bg-muted/20">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <Link href={getPersonRoute(m.personSlug)} className="text-sm font-semibold text-primary hover:underline">
                        {m.summary?.displayName ?? m.personName}
                      </Link>
                      <div className="text-xs text-muted-foreground mt-1">
                        {[m.summary?.party, m.summary?.house, m.summary?.constituency].filter(Boolean).join(" · ")}
                      </div>
                    </div>
                    {m.summary?.webUrl && (
                      <a href={m.summary.webUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-primary inline-flex items-center gap-1 hover:underline">
                        Parliament profile <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  <div className="mt-2 text-xs text-muted-foreground">
                    Votes: {m.activity.presence.votesSampleCount} ({m.activity.presence.ayeCount}/{m.activity.presence.noCount}/{m.activity.presence.tellerCount}) ·
                    Contributions: {m.activity.presence.contributionsSampleCount} · Questions: {m.activity.presence.questionsSampleCount}
                  </div>
                  <button
                    type="button"
                    className="mt-2 text-xs font-medium text-primary hover:underline"
                    onClick={() =>
                      setExpandedMemberKey((prev) =>
                        prev === `${m.personId}-${m.parliamentMemberId}` ? null : `${m.personId}-${m.parliamentMemberId}`,
                      )
                    }
                  >
                    {expandedMemberKey === `${m.personId}-${m.parliamentMemberId}` ? "Hide details" : "View details"}
                  </button>

                  {expandedMemberKey === `${m.personId}-${m.parliamentMemberId}` && (
                    <div className="mt-3 grid grid-cols-1 lg:grid-cols-3 gap-3">
                      <div>
                        <h3 className="text-xs font-semibold text-foreground mb-1">Recent votes</h3>
                        <ul className="space-y-1">
                          {m.activity.votes.length === 0 && <li className="text-xs text-muted-foreground">No recent votes in sample.</li>}
                          {m.activity.votes.map((v) => (
                            <li key={v.id} className="text-xs text-foreground">
                              {v.date ? new Date(v.date).toLocaleDateString("en-GB") : "Unknown"} · {v.voted}
                              {v.title ? ` · ${v.title}` : ""}
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <h3 className="text-xs font-semibold text-foreground mb-1">Written questions</h3>
                        <ul className="space-y-1">
                          {m.activity.writtenQuestions.length === 0 && (
                            <li className="text-xs text-muted-foreground">No recent written questions in sample.</li>
                          )}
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
                          {m.activity.contributions.length === 0 && (
                            <li className="text-xs text-muted-foreground">No recent contributions in sample.</li>
                          )}
                          {m.activity.contributions.map((c, i) => (
                            <li key={`${c.debateId ?? "d"}-${i}`} className="text-xs text-foreground">
                              {c.debateTitle ?? "Debate contribution"}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Card>
        )}

        <Card className="p-5 mb-10">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-sm font-semibold text-foreground">Associated organisations</div>
              <div className="mt-1 text-xs text-muted-foreground">
                Organisations connected to people listed as APPG officers/support (derived via donations and declared interests).
              </div>
            </div>
            <Badge variant="neutral">v1</Badge>
          </div>

          {!associated?.organisations?.length ? (
            <div className="mt-4 text-sm text-muted-foreground">No associated organisations found yet.</div>
          ) : (
            <ul className="mt-4 space-y-3">
              {associated.organisations.slice(0, 10).map((o) => (
                <li key={o.organisationId} className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <Link
                      href={getOrganisationRoute(o.organisationSlug)}
                      className="text-sm font-medium text-primary hover:underline"
                    >
                      {o.organisationName}
                    </Link>
                    <div className="mt-1 text-xs text-muted-foreground">
                      <div>{o.relationLabel}</div>
                      <div>
                        {o.donationCount ? `${o.donationCount} donation${o.donationCount === 1 ? "" : "s"}` : "0 donations"}
                        {" · "}
                        {o.interestCount ? `${o.interestCount} interest${o.interestCount === 1 ? "" : "s"}` : "0 interests"}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-semibold text-emerald-700">{formatMoney(o.totalAmount)}</div>
                    <Badge
                      variant={o.evidenceBand === "High" ? "success" : o.evidenceBand === "Medium" ? "warning" : "neutral"}
                      className="mt-2"
                      title="Evidence density label for this association."
                    >
                      Evidence: {o.evidenceBand}
                    </Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <ExplainDataPanel
          sources={[]}
          note="This section is descriptive: it links organisations to an APPG via officers/support people, then summarises donations and declared interests connected to those people."
        />
      </Container>
    </>
  );
}

