import { shortDate } from "@/lib/format";
import * as React from "react";
import { useParams, Link } from "wouter";
import { Container, Card, PageIntro, EmptyState } from "@/components/shared";
import { Loader2, FileText, ArrowLeft } from "lucide-react";
import { getCouncilRoute, getLocalPlanningDetailRoute } from "@/lib/routes";

type PlanningApp = {
  id: number;
  reference: string;
  title: string | null;
  status: string | null;
  applicantRaw: string;
  organisationId: number | null;
  decidedAt: string | null;
  sourceUrl: string | null;
};

type Response = {
  council: { slug: string; name: string };
  applications: PlanningApp[];
};

export default function LocalCouncilPlanning() {
  const params = useParams();
  const slug = params.slug ?? "";
  const [data, setData] = React.useState<Response | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/local/councils/${encodeURIComponent(slug)}/planning?limit=100`)
      .then((res) => {
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(res.statusText);
        return res.json();
      })
      .then((d: Response | null) => {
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
          <p className="text-muted-foreground">Loading planning applications…</p>
        </div>
      </Container>
    );
  }

  if (error || !data) {
    return (
      <Container className="py-12">
        <EmptyState
          icon={FileText}
          title={error ? "Something went wrong" : "Not found"}
          description={error ?? "Council or planning list not found."}
        />
      </Container>
    );
  }

  const { council, applications } = data;

  return (
    <Container className="py-12 pb-24">
      <Link href={getCouncilRoute(council.slug)} className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline mb-6">
        <ArrowLeft className="w-4 h-4" />
        Back to {council.name}
      </Link>

      <PageIntro
        title={`Planning applications — ${council.name}`}
        description="Applications we have on file for this council. Open one for full detail and links to the source."
      />

      {applications.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No planning applications"
          description="No applications to show. The government’s national planning applications dataset (planning.data.gov.uk) is still being built and holds no applications yet."
        />
      ) : (
        <ul className="space-y-3">
          {applications.map((p) => (
            <li key={p.id}>
              <Link href={getLocalPlanningDetailRoute(p.id)}>
                <Card className="p-4 hover:border-primary/40 hover:shadow-md transition-all cursor-pointer group">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="font-semibold text-foreground group-hover:text-primary">
                        {p.reference}
                        {p.title ? ` — ${p.title}` : ""}
                      </div>
                      <p className="text-sm text-muted-foreground mt-1">
                        Applicant: {p.applicantRaw}
                      </p>
                      {(p.status || p.decidedAt) && (
                        <p className="text-xs text-muted-foreground mt-1">
                          {p.status ?? ""}
                          {p.status && p.decidedAt ? " · " : ""}
                          {p.decidedAt ? shortDate(p.decidedAt) : ""}
                        </p>
                      )}
                    </div>
                    <span className="text-sm font-medium text-primary shrink-0">View →</span>
                  </div>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Container>
  );
}
