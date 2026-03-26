import { useQuery } from "@tanstack/react-query";
import { Activity, AlertCircle, CheckCircle2, Loader2, ShieldAlert, TimerReset } from "lucide-react";
import { Link } from "wouter";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { Card, EmptyState } from "@/components/shared";
import { adminFetch } from "@/lib/adminFetch";

const baseUrl = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

type IngestionRunsResponse = {
  runs: Array<{
    id: number;
    status: string;
    recordsErrored: number;
    recordsCreated: number;
    createdAt: string;
  }>;
};

type WatchlistDriftResponse = {
  entries: Array<{
    watchlistId: number;
    watchlistName: string;
    daysStale: number | null;
    lastRunStatus: string | null;
  }>;
};

type SourceCoverageResponse = {
  rows: Array<{ sourceType: string; recordType: string; recordCount: number }>;
};

type VerificationResponse = {
  summary: {
    duplicatePeopleCount: number;
    duplicateOrgsCount: number;
    duplicateRecordGroupsCount: number;
    orphanRecordsCount: number;
  };
};

export default function AdminQualityDashboard() {
  const { data: runsData, isLoading, isError } = useQuery({
    queryKey: ["admin-quality", "runs"],
    queryFn: async () => {
      const res = await adminFetch(`${baseUrl}/api/admin/ingest/runs?page=1&limit=20`);
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return (await res.json()) as IngestionRunsResponse;
    },
  });

  const { data: driftData } = useQuery({
    queryKey: ["admin-quality", "drift"],
    queryFn: async () => {
      const res = await fetch(`${baseUrl}/api/analytics/watchlist-drift?limit=8`);
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return (await res.json()) as WatchlistDriftResponse;
    },
    staleTime: 5 * 60 * 1000,
  });

  const { data: coverageData } = useQuery({
    queryKey: ["admin-quality", "coverage"],
    queryFn: async () => {
      const res = await fetch(`${baseUrl}/api/analytics/source-coverage`);
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return (await res.json()) as SourceCoverageResponse;
    },
    staleTime: 10 * 60 * 1000,
  });

  const { data: verificationData } = useQuery({
    queryKey: ["admin-quality", "verification"],
    queryFn: async () => {
      const res = await adminFetch(
        `${baseUrl}/api/admin/verification?limitPeople=25&limitOrgs=25&limitRecordGroups=20&limitOrphans=50`,
      );
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return (await res.json()) as VerificationResponse;
    },
    staleTime: 10 * 60 * 1000,
  });

  if (isLoading) {
    return (
      <AdminLayout>
        <div className="py-16 flex flex-col items-center text-muted-foreground">
          <Loader2 className="w-8 h-8 animate-spin mb-3" />
          Loading quality dashboard...
        </div>
      </AdminLayout>
    );
  }

  if (isError || !runsData) {
    return (
      <AdminLayout>
        <EmptyState icon={AlertCircle} title="Failed to load quality dashboard" description="Check the API and refresh." />
      </AdminLayout>
    );
  }

  const latestRuns = runsData.runs.slice(0, 8);
  const latestFailed = latestRuns.filter((r) => r.status === "failed").length;
  const latestWithErrors = latestRuns.filter((r) => (r.recordsErrored ?? 0) > 0).length;
  const staleWatchlists = (driftData?.entries ?? []).filter((e) => (e.daysStale ?? 0) >= 7).length;
  const totalCoverageRows = coverageData?.rows?.length ?? 0;
  const verificationSummary = verificationData?.summary;

  return (
    <AdminLayout>
      <div className="flex items-center gap-2 mb-6">
        <Activity className="w-6 h-6 text-primary" />
        <h2 className="text-2xl font-serif font-bold text-foreground">Quality dashboard</h2>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
        <Card className="p-4">
          <div className="text-xs text-muted-foreground">Latest run failures</div>
          <div className="mt-1 text-2xl font-bold">{latestFailed}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-muted-foreground">Runs with row errors</div>
          <div className="mt-1 text-2xl font-bold">{latestWithErrors}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-muted-foreground">Watchlists stale 7d+</div>
          <div className="mt-1 text-2xl font-bold">{staleWatchlists}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-muted-foreground">Source coverage rows</div>
          <div className="mt-1 text-2xl font-bold">{totalCoverageRows}</div>
        </Card>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Card className="p-4 xl:col-span-2">
          <div className="flex items-center justify-between">
            <div className="font-semibold text-foreground">Recent ingestion health</div>
            <Link href="/admin/ingestion" className="text-xs text-primary hover:underline">Open ingestion history</Link>
          </div>
          <div className="mt-3 space-y-2">
            {latestRuns.map((r) => (
              <div key={r.id} className="text-sm flex items-center justify-between border border-border rounded-lg p-2">
                <span>Run #{r.id}</span>
                <span className="text-muted-foreground">
                  {r.status} · created {r.recordsCreated} · errored {r.recordsErrored}
                </span>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-4">
          <div className="font-semibold text-foreground">Verification snapshot</div>
          {verificationSummary ? (
            <div className="mt-3 space-y-2 text-sm">
              <div className="flex items-center justify-between"><span>Duplicate people</span><span>{verificationSummary.duplicatePeopleCount}</span></div>
              <div className="flex items-center justify-between"><span>Duplicate organisations</span><span>{verificationSummary.duplicateOrgsCount}</span></div>
              <div className="flex items-center justify-between"><span>Duplicate record groups</span><span>{verificationSummary.duplicateRecordGroupsCount}</span></div>
              <div className="flex items-center justify-between"><span>Orphan records</span><span>{verificationSummary.orphanRecordsCount}</span></div>
            </div>
          ) : (
            <div className="mt-3 text-sm text-muted-foreground">No verification data.</div>
          )}
          <div className="mt-4 flex gap-2">
            <Link href="/admin/verification" className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded border border-border hover:bg-slate-100">
              <ShieldAlert className="w-3.5 h-3.5" /> Verification
            </Link>
            <Link href="/admin/review" className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded border border-border hover:bg-slate-100">
              <CheckCircle2 className="w-3.5 h-3.5" /> Review queue
            </Link>
            <Link href="/admin/watchlist" className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded border border-border hover:bg-slate-100">
              <TimerReset className="w-3.5 h-3.5" /> Watchlist
            </Link>
          </div>
        </Card>
      </div>
    </AdminLayout>
  );
}

