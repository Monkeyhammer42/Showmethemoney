import { shortDate } from "@/lib/format";
import * as React from "react";
import { useParams, Link } from "wouter";
import { Container, Card, EmptyState } from "@/components/shared";
import { Loader2, FileText, ArrowLeft, ExternalLink } from "lucide-react";
import { getCouncilRoute } from "@/lib/routes";

type Response = {
  application: {
    id: number;
    reference: string;
    title: string | null;
    addressText: string | null;
    applicantRaw: string;
    status: string | null;
    decidedAt: string | null;
    sourceUrl: string | null;
    organisationId: number | null;
  };
  council: { slug: string; name: string } | null;
};

export default function LocalPlanningDetail() {
  const params = useParams();
  const id = params.id ?? "";
  const [data, setData] = React.useState<Response | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const numId = parseInt(id, 10);
    if (!Number.isInteger(numId) || numId < 1) {
      setLoading(false);
      setError("Invalid ID");
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/local/planning/${numId}`)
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
  }, [id]);

  if (loading) {
    return (
      <Container className="py-12">
        <div className="flex flex-col items-center justify-center py-20 gap-4">
          <Loader2 className="w-10 h-10 animate-spin text-primary" />
          <p className="text-muted-foreground">Loading application…</p>
        </div>
      </Container>
    );
  }

  if (error || !data) {
    return (
      <Container className="py-12">
        <EmptyState
          icon={FileText}
          title={error ? "Something went wrong" : "Application not found"}
          description={error ?? "No planning application with this ID."}
        />
      </Container>
    );
  }

  const { application, council } = data;

  return (
    <Container className="py-12 pb-24">
      {council && (
        <Link
          href={getCouncilRoute(council.slug)}
          className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline mb-6"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to {council.name}
        </Link>
      )}

      <Card className="p-6 md:p-8">
        <div className="flex items-start gap-4 mb-6">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <FileText className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <h1 className="text-2xl md:text-3xl font-serif font-bold text-foreground">
              {application.reference}
              {application.title ? ` — ${application.title}` : ""}
            </h1>
            {application.status && (
              <p className="mt-2 text-muted-foreground font-medium">{application.status}</p>
            )}
          </div>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Applicant (as published)</dt>
            <dd className="mt-1 text-foreground font-medium">{application.applicantRaw}</dd>
          </div>
          {application.addressText && (
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Address</dt>
              <dd className="mt-1 text-foreground">{application.addressText}</dd>
            </div>
          )}
          {application.decidedAt && (
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Decided</dt>
              <dd className="mt-1 text-foreground">{shortDate(application.decidedAt)}</dd>
            </div>
          )}
          {council && (
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Council</dt>
              <dd className="mt-1">
                <Link href={getCouncilRoute(council.slug)} className="font-medium text-primary hover:underline">
                  {council.name}
                </Link>
              </dd>
            </div>
          )}
        </dl>

        {application.organisationId != null && (
          <p className="mt-4 text-sm text-muted-foreground">
            Linked to an organisation in our database (ID: {application.organisationId}). Use Search or the
            organisation list to find that organisation’s profile.
          </p>
        )}

        {application.sourceUrl && (
          <a
            href={application.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-6 inline-flex items-center gap-2 rounded-xl border-2 border-primary/30 bg-primary/5 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/10"
          >
            <ExternalLink className="w-4 h-4" />
            Open source page
          </a>
        )}

        <p className="mt-6 text-xs text-muted-foreground leading-relaxed">
          Planning data is from our imports and seed. We link to the council’s published source when we have it. This
          is for transparency and research—not a substitute for the authority’s own register.
        </p>
      </Card>
    </Container>
  );
}
