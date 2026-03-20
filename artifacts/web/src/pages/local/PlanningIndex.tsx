import * as React from "react";
import { Link } from "wouter";
import { Container, Card, PageIntro, EmptyState } from "@/components/shared";
import { Loader2, FileText, MapPin } from "lucide-react";
import { getCouncilRoute, getLocalPlanningDetailRoute } from "@/lib/routes";

type PlanningApp = {
  id: number;
  reference: string;
  title: string | null;
  status: string | null;
  applicantRaw: string;
  decidedAt: string | null;
  councilId: number;
  councilSlug: string;
  councilName: string;
};

type Response = {
  applications: PlanningApp[];
};

export default function PlanningIndex() {
  const [data, setData] = React.useState<Response | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [councilFilter, setCouncilFilter] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("");

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams();
    if (councilFilter) params.set("council", councilFilter);
    if (statusFilter) params.set("status", statusFilter);
    params.set("limit", "100");
    fetch(`/api/local/planning?${params.toString()}`)
      .then((res) => {
        if (!res.ok) throw new Error(res.statusText);
        return res.json();
      })
      .then((d: Response) => {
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
  }, [councilFilter, statusFilter]);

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

  if (error) {
    return (
      <Container className="py-12">
        <EmptyState
          icon={FileText}
          title="Something went wrong"
          description={error}
        />
      </Container>
    );
  }

  const applications = data?.applications ?? [];

  return (
    <Container className="py-12 pb-24 min-w-0">
      <PageIntro
        title="Planning applications"
        description="Browse planning applications across councils. Filter by council or status. Data is from our seed (SEED_PROFILE=local-demo) and manual imports. If you see no applications, run the seed or import from planning.data.gov.uk."
      />

      <div className="mb-6 flex flex-wrap gap-4">
        <div>
          <label className="text-xs font-medium text-muted-foreground block mb-1">Council slug</label>
          <input
            type="text"
            value={councilFilter}
            onChange={(e) => setCouncilFilter(e.target.value)}
            placeholder="e.g. riversdale"
            className="rounded-lg border border-border px-3 py-2 text-sm w-40"
          />
        </div>
        <div>
          <label className="text-xs font-medium text-muted-foreground block mb-1">Status</label>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-border px-3 py-2 text-sm"
          >
            <option value="">All</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
      </div>

      {applications.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No planning applications"
          description="No applications match your filters. Try a different council or status."
        />
      ) : (
        <ul className="space-y-3">
          {applications.map((p) => (
            <li key={p.id}>
              <Link href={getLocalPlanningDetailRoute(p.id)}>
                <Card className="p-4 hover:border-primary/40 hover:shadow-md transition-all cursor-pointer group">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="font-semibold text-foreground group-hover:text-primary">
                        {p.reference}
                        {p.title ? ` — ${p.title}` : ""}
                      </div>
                      <p className="text-sm text-muted-foreground mt-1">
                        Applicant: {p.applicantRaw}
                      </p>
                      <div className="flex items-center gap-2 mt-2">
                        <Link
                          href={getCouncilRoute(p.councilSlug)}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                        >
                          <MapPin className="w-3 h-3" />
                          {p.councilName}
                        </Link>
                        {(p.status || p.decidedAt) && (
                          <span className="text-xs text-muted-foreground">
                            {p.status ?? ""}
                            {p.status && p.decidedAt ? " · " : ""}
                            {p.decidedAt ? new Date(p.decidedAt).toLocaleDateString() : ""}
                          </span>
                        )}
                      </div>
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
