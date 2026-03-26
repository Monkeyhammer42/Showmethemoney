import * as React from "react";
import { useParams, Link } from "wouter";
import { Container, Card, PageIntro, EmptyState, Badge } from "@/components/shared";
import { Loader2, Building2, Users, MapPin, FileText, ChevronRight } from "lucide-react";
import { getPersonRoute, getCouncilPlanningRoute, getLocalPlanningDetailRoute } from "@/lib/routes";
import { ReportIssueSubjectSetter } from "@/contexts/ReportIssueContext";

type CouncilDetail = {
  council: {
    id: number;
    slug: string;
    name: string;
    country: string;
    tier: string | null;
    gssCode: string | null;
    websiteUrl: string | null;
  };
  wards: Array<{ id: number; slug: string; name: string; gssCode: string | null }>;
  members: Array<{
    personId: number;
    slug: string;
    name: string;
    party: string | null;
    role: string;
    wardSlug: string | null;
    wardName: string | null;
  }>;
  committees: Array<{ id: number; slug: string; name: string; committeeType: string | null }>;
  planningTeaser: Array<{
    id: number;
    reference: string;
    title: string | null;
    status: string | null;
    applicantRaw: string;
    organisationId: number | null;
    decidedAt: string | null;
    sourceUrl: string | null;
  }>;
};

export default function LocalCouncilProfile() {
  const params = useParams();
  const slug = params.slug ?? "";
  const [data, setData] = React.useState<CouncilDetail | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/local/councils/${encodeURIComponent(slug)}`)
      .then((res) => {
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(res.statusText);
        return res.json();
      })
      .then((d: CouncilDetail | null) => {
        if (!cancelled) setData(d);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Failed to load");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  if (loading) {
    return (
      <Container className="py-12">
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <Loader2 className="w-10 h-10 animate-spin text-primary" />
          <p className="text-muted-foreground">Loading council…</p>
        </div>
      </Container>
    );
  }

  if (error || !data) {
    return (
      <Container className="py-12">
        <EmptyState
          icon={Building2}
          title={error ? "Something went wrong" : "Council not found"}
          description={error ?? "No council exists with this slug. Check the URL or browse from the councils list."}
        />
      </Container>
    );
  }

  const { council, wards, members, committees, planningTeaser } = data;

  return (
    <Container className="py-12 pb-24 min-w-0">
      <ReportIssueSubjectSetter subjectType="council" subjectId={council.id} />
      <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-6 mb-10">
        <div className="flex items-start gap-4">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Building2 className="h-8 w-8" />
          </div>
          <div>
            <h1 className="text-3xl md:text-4xl font-serif font-bold text-foreground tracking-tight">{council.name}</h1>
            <p className="mt-2 text-muted-foreground">
              {council.country}
              {council.tier ? ` · ${council.tier}` : ""}
              {council.gssCode ? ` · ${council.gssCode}` : ""}
            </p>
            {council.websiteUrl && (
              <a
                href={council.websiteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
              >
                Council website →
              </a>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-8">
          {wards.length > 0 && (
            <Card className="p-6">
              <h2 className="text-xl font-bold font-serif text-foreground flex items-center gap-2 mb-4">
                <MapPin className="w-5 h-5 text-primary" />
                Wards
              </h2>
              <ul className="space-y-2">
                {wards.map((w) => (
                  <li key={w.id} className="flex items-center justify-between py-2 border-b border-border/50 last:border-0">
                    <span className="font-medium">{w.name}</span>
                    {w.gssCode && <Badge variant="neutral">{w.gssCode}</Badge>}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card className="p-6">
            <h2 className="text-xl font-bold font-serif text-foreground flex items-center gap-2 mb-4">
              <Users className="w-5 h-5 text-primary" />
              Current members
            </h2>
            {members.length === 0 ? (
              <p className="text-sm text-muted-foreground">No current members on file.</p>
            ) : (
              <ul className="space-y-3">
                {members.map((m) => (
                  <li key={m.personId}>
                    <Link
                      href={getPersonRoute(m.slug)}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border/50 hover:border-primary/30 hover:bg-primary/5 transition-colors group"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-foreground group-hover:text-primary">{m.name}</span>
                        <div className="text-sm text-muted-foreground mt-0.5">
                          {m.role}
                          {m.wardName ? ` · ${m.wardName}` : ""}
                          {m.party ? ` · ${m.party}` : ""}
                        </div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-muted-foreground shrink-0" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-8">
          {committees.length > 0 && (
            <Card className="p-6">
              <h2 className="text-lg font-bold font-serif text-foreground mb-4">Committees</h2>
              <ul className="space-y-2">
                {committees.map((c) => (
                  <li key={c.id} className="py-2 border-b border-border/50 last:border-0">
                    <span className="font-medium">{c.name}</span>
                    {c.committeeType && (
                      <Badge variant="outline" className="ml-2 text-xs">
                        {c.committeeType}
                      </Badge>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card className="p-6">
            <h2 className="text-lg font-bold font-serif text-foreground flex items-center gap-2 mb-4">
              <FileText className="w-5 h-5 text-primary" />
              Recent planning
            </h2>
            {planningTeaser.length === 0 ? (
              <p className="text-sm text-muted-foreground">No planning applications on file.</p>
            ) : (
              <>
                <ul className="space-y-2">
                  {planningTeaser.map((p) => (
                    <li key={p.id}>
                      <Link
                        href={getLocalPlanningDetailRoute(p.id)}
                        className="block py-2 text-sm font-medium text-primary hover:underline"
                      >
                        {p.reference}
                        {p.title ? ` — ${p.title}` : ""}
                      </Link>
                      <p className="text-xs text-muted-foreground pl-0">
                        Applicant: {p.applicantRaw}
                        {p.status ? ` · ${p.status}` : ""}
                      </p>
                    </li>
                  ))}
                </ul>
                <Link
                  href={getCouncilPlanningRoute(council.slug)}
                  className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
                >
                  View all planning applications →
                </Link>
              </>
            )}
          </Card>
        </div>
      </div>
    </Container>
  );
}
