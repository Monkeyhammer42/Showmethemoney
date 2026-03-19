import * as React from "react";
import { Link } from "wouter";
import { Container, Card, PageIntro, EmptyState } from "@/components/shared";
import { Loader2, Building2, Search } from "lucide-react";
import { getCouncilRoute } from "@/lib/routes";

type CouncilSummary = {
  id: number;
  slug: string;
  name: string;
  country: string;
  tier: string | null;
};

export default function LocalCouncils() {
  const [q, setQ] = React.useState("");
  const [councils, setCouncils] = React.useState<CouncilSummary[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    params.set("limit", "50");
    fetch(`/api/local/councils?${params.toString()}`)
      .then((res) => {
        if (!res.ok) throw new Error(res.statusText);
        return res.json();
      })
      .then((data: { councils: CouncilSummary[] }) => {
        if (!cancelled) setCouncils(data.councils ?? []);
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
  }, [q]);

  return (
    <Container className="py-12 pb-24">
      <PageIntro
        title="Councils"
        description="Search or browse local authorities. Click a council to see wards, current councillors, committees, and planning applications."
      />

      <div className="mb-8">
        <label className="text-sm font-medium text-muted-foreground block mb-2">Search by name or slug</label>
        <div className="relative max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="e.g. Riversdale"
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border-2 border-border bg-background focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none"
          />
        </div>
      </div>

      {error && (
        <div className="mb-6 rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/30 p-4 text-sm text-red-800 dark:text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <Card className="p-12 flex flex-col items-center justify-center gap-4">
          <Loader2 className="w-10 h-10 animate-spin text-primary" />
          <p className="text-muted-foreground">Loading councils…</p>
        </Card>
      ) : councils.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No councils found"
          description={q.trim() ? "Try a different search term, or clear the search to see all councils." : "No council data has been loaded yet. Run the local-demo seed to add Riversdale."}
        />
      ) : (
        <ul className="space-y-3">
          {councils.map((c) => (
            <li key={c.id}>
              <Link href={getCouncilRoute(c.slug)}>
                <Card className="p-4 flex items-center gap-4 hover:border-primary/40 hover:shadow-md transition-all cursor-pointer group">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary group-hover:bg-primary/20">
                    <Building2 className="h-6 w-6" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-lg font-semibold text-foreground group-hover:text-primary transition-colors">
                      {c.name}
                    </h3>
                    <p className="text-sm text-muted-foreground mt-0.5">
                      {c.country}
                      {c.tier ? ` · ${c.tier}` : ""}
                    </p>
                  </div>
                  <span className="text-sm font-medium text-primary shrink-0">View →</span>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Container>
  );
}
