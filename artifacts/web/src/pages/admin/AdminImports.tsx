import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Download } from "lucide-react";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { Badge, Window } from "@/components/shared";
import { formatDateTime } from "@/lib/format";
import { adminFetch } from "@/lib/adminFetch";

type Entry = {
  id: number;
  step: string;
  stepLabel: string;
  status: string;
  startedAt: string | null;
  finishedAt: string | null;
  durationMinutes: number | null;
  recordsAdded: number | null;
  peopleAdded: number | null;
  organisationsAdded: number | null;
  rolesAdded: number | null;
  message: string | null;
  trigger: string | null;
};

type Status = {
  tableReady: boolean;
  steps: Array<{ step: string; stepLabel: string; lastRun: Entry | null; lastSuccessAt: string | null }>;
  recent: Entry[];
  recentRowErrors: Array<{ runId: number; message: string; count: number }>;
};

const STATUS_TEXT: Record<string, string> = {
  completed: "Finished",
  failed: "Failed",
  running: "Running (or stopped without finishing)",
  skipped: "Skipped",
};

function statusBadge(status: string) {
  const variant = status === "completed" ? "success" : status === "failed" ? "danger" : status === "running" ? "warning" : "neutral";
  return <Badge variant={variant}>{STATUS_TEXT[status] ?? status}</Badge>;
}

function n(v: number | null): string {
  if (v == null) return "—";
  return v > 0 ? `+${v.toLocaleString("en-GB")}` : v.toLocaleString("en-GB");
}

/** Days since a date, for the "is this stale?" hint. */
function daysAgo(iso: string | null): number | null {
  if (!iso) return null;
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
}

export default function AdminImports() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["admin-imports"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/imports");
      if (!res.ok) throw new Error(res.status === 401 ? "Please sign in again." : res.statusText);
      return (await res.json()) as Status;
    },
    refetchInterval: 60_000,
  });

  return (
    <AdminLayout>
      <div className="flex items-center gap-2 mb-2">
        <Download className="w-6 h-6 text-primary" aria-hidden="true" />
        <h2 className="text-2xl font-bold">Imports</h2>
      </div>
      <p className="mb-6 max-w-3xl">
        When each data source was last imported, and what changed. The weekly import runs on GitHub every Monday
        at about 03:17 (UK time in winter). This page refreshes every minute.
      </p>

      {isLoading && (
        <p className="flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Loading…
        </p>
      )}
      {isError && <p className="text-[#d4351c] font-bold">Could not load import status.</p>}

      {data && !data.tableReady && (
        <p className="border-l-4 border-[#f47738] bg-white p-3 mb-6">
          The import log table does not exist yet. It is created the next time the weekly import runs
          (its first step updates the database tables).
        </p>
      )}

      {data && (
        <>
          <Window id="imp-sources" title="Each source" className="mb-8">
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <caption className="sr-only">Latest import for each source</caption>
                <thead>
                  <tr className="text-left border-b-2 border-[#0b0c0c]">
                    <th scope="col" className="py-2 pr-4">Source</th>
                    <th scope="col" className="py-2 pr-4">Last run</th>
                    <th scope="col" className="py-2 pr-4">Result</th>
                    <th scope="col" className="py-2 pr-4">Last finished successfully</th>
                  </tr>
                </thead>
                <tbody>
                  {data.steps.map((s) => {
                    const age = daysAgo(s.lastSuccessAt);
                    return (
                      <tr key={s.step} className="border-b border-[#b1b4b6] align-top">
                        <th scope="row" className="py-2 pr-4 font-bold text-left">{s.stepLabel}</th>
                        <td className="py-2 pr-4">{s.lastRun?.startedAt ? formatDateTime(s.lastRun.startedAt) : "Never"}</td>
                        <td className="py-2 pr-4">
                          {s.lastRun ? statusBadge(s.lastRun.status) : "—"}
                          {s.lastRun?.message && <p className="mt-1 text-xs break-words">{s.lastRun.message}</p>}
                        </td>
                        <td className="py-2 pr-4">
                          {s.lastSuccessAt ? formatDateTime(s.lastSuccessAt) : "Never"}
                          {age != null && age > 8 && (
                            <p className="mt-1 text-xs font-bold text-[#d4351c]">Over a week ago — check GitHub Actions</p>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Window>

          <Window id="imp-recent" title="Recent import steps" className="mb-8">
            {data.recent.length === 0 ? (
              <p>No imports logged yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <caption className="sr-only">Recent import steps, newest first</caption>
                  <thead>
                    <tr className="text-left border-b-2 border-[#0b0c0c]">
                      <th scope="col" className="py-2 pr-3">Started</th>
                      <th scope="col" className="py-2 pr-3">Step</th>
                      <th scope="col" className="py-2 pr-3">Result</th>
                      <th scope="col" className="py-2 pr-3">Minutes</th>
                      <th scope="col" className="py-2 pr-3">Records</th>
                      <th scope="col" className="py-2 pr-3">People</th>
                      <th scope="col" className="py-2 pr-3">Organisations</th>
                      <th scope="col" className="py-2 pr-3">Roles</th>
                      <th scope="col" className="py-2 pr-3">Ran on</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recent.map((e) => (
                      <tr key={e.id} className="border-b border-[#b1b4b6] align-top">
                        <td className="py-2 pr-3 whitespace-nowrap">{e.startedAt ? formatDateTime(e.startedAt) : "—"}</td>
                        <td className="py-2 pr-3">{e.stepLabel}</td>
                        <td className="py-2 pr-3">
                          {statusBadge(e.status)}
                          {e.message && <p className="mt-1 text-xs break-words max-w-xs">{e.message}</p>}
                        </td>
                        <td className="py-2 pr-3">{e.durationMinutes ?? "—"}</td>
                        <td className="py-2 pr-3">{n(e.recordsAdded)}</td>
                        <td className="py-2 pr-3">{n(e.peopleAdded)}</td>
                        <td className="py-2 pr-3">{n(e.organisationsAdded)}</td>
                        <td className="py-2 pr-3">{n(e.rolesAdded)}</td>
                        <td className="py-2 pr-3">{e.trigger === "github-actions" ? "GitHub" : e.trigger ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-3 text-xs">
              Numbers show the change in each table during that step (a minus number means rows were removed or merged).
            </p>
          </Window>

          <Window id="imp-errors" title="Rows that could not be imported (latest runs)">
            {data.recentRowErrors.length === 0 ? (
              <p>No row errors in the latest runs.</p>
            ) : (
              <ul className="list-disc pl-5 text-sm space-y-1">
                {data.recentRowErrors.map((e) => (
                  <li key={`${e.runId}-${e.message}`}>
                    Run #{e.runId}: {e.count.toLocaleString("en-GB")} × {e.message}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs">
              Full detail for each run is on the Ingestion history page.
            </p>
          </Window>
        </>
      )}
    </AdminLayout>
  );
}
