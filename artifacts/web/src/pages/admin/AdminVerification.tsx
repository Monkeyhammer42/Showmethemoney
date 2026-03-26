import React, { useState } from "react";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { Card, Badge, EmptyState } from "@/components/shared";
import { Link } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Loader2,
  ShieldCheck,
  AlertCircle,
  RefreshCw,
  Users,
  Building2,
  FileStack,
  Unlink,
  Trash2,
  Merge,
} from "lucide-react";
import { formatRecordTypeLabel, formatMoney } from "@/lib/format";
import { getRecordRoute, getPersonRoute, getOrganisationRoute } from "@/lib/routes";
import { adminFetch } from "@/lib/adminFetch";

const baseUrl = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

type VerificationReport = {
  duplicatePeople: Array<{ ids: number[]; names: string[]; slugs: string[] }>;
  duplicateOrganisations: Array<{
    ids: number[];
    names: string[];
    slugs: string[];
    companiesHouseIds: (string | null)[];
  }>;
  duplicateRecords: Array<{
    recordType: string;
    title: string;
    amount: string | null;
    sourceId: number;
    ecRef: string | null;
    count: number;
    recordIds: number[];
  }>;
  orphanRecords: Array<{
    recordId: number;
    title: string;
    recordType: string;
    issue: "person" | "organisation" | "appg";
    missingId: number;
  }>;
  summary: {
    duplicatePeopleCount: number;
    duplicateOrgsCount: number;
    duplicateRecordGroupsCount: number;
    orphanRecordsCount: number;
  };
};

async function fetchVerification(): Promise<VerificationReport> {
  const res = await adminFetch(`${baseUrl}/api/admin/verification`);
  if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
  return res.json();
}

async function mergePeople(keepId: number, mergeId: number): Promise<void> {
  const res = await adminFetch(`${baseUrl}/api/admin/verification/merge-people`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ keepId, mergeId }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error ?? "Merge failed");
  }
}

async function mergeOrganisations(keepId: number, mergeId: number): Promise<void> {
  const res = await adminFetch(`${baseUrl}/api/admin/verification/merge-organisations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ keepId, mergeId }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error ?? "Merge failed");
  }
}

async function deleteDuplicateRecords(keepId: number, deleteIds: number[]): Promise<{ deleted: number }> {
  const res = await adminFetch(`${baseUrl}/api/admin/verification/delete-duplicate-records`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ keepId, deleteIds }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error ?? "Delete failed");
  }
  return res.json();
}

async function dismissDuplicatePair(recordIdA: number, recordIdB: number): Promise<void> {
  const res = await adminFetch(`${baseUrl}/api/admin/verification/dismiss-duplicate-pair`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ recordIdA, recordIdB }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error ?? "Dismiss failed");
  }
}

async function deleteOrphanRecord(recordId: number): Promise<void> {
  const res = await adminFetch(`${baseUrl}/api/admin/verification/delete-orphan-record`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ recordId }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error ?? "Delete failed");
  }
}

export default function AdminVerification() {
  const queryClient = useQueryClient();
  const [mergePeoplePick, setMergePeoplePick] = useState<{ keepId: number; mergeId: number } | null>(null);
  const [mergeOrgsPick, setMergeOrgsPick] = useState<{ keepId: number; mergeId: number } | null>(null);
  const [recordGroupPick, setRecordGroupPick] = useState<{ keepId: number; deleteIds: number[] } | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["admin", "verification"],
    queryFn: fetchVerification,
  });

  const mergePeopleMut = useMutation({
    mutationFn: ({ keepId, mergeId }: { keepId: number; mergeId: number }) => mergePeople(keepId, mergeId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "verification"] });
      setMergePeoplePick(null);
    },
  });

  const mergeOrgsMut = useMutation({
    mutationFn: ({ keepId, mergeId }: { keepId: number; mergeId: number }) => mergeOrganisations(keepId, mergeId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "verification"] });
      setMergeOrgsPick(null);
    },
  });

  const deleteDupRecordsMut = useMutation({
    mutationFn: ({ keepId, deleteIds }: { keepId: number; deleteIds: number[] }) =>
      deleteDuplicateRecords(keepId, deleteIds),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["admin", "verification"] });
      setRecordGroupPick(null);
      alert(`Deleted ${result.deleted} duplicate record(s).`);
    },
  });

  const deleteOrphanMut = useMutation({
    mutationFn: (recordId: number) => deleteOrphanRecord(recordId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "verification"] });
    },
  });

  const dismissPairMut = useMutation({
    mutationFn: ({ a, b }: { a: number; b: number }) => dismissDuplicatePair(a, b),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "verification"] });
    },
  });

  const totalIssues =
    (data?.summary.duplicatePeopleCount ?? 0) +
    (data?.summary.duplicateOrgsCount ?? 0) +
    (data?.summary.duplicateRecordGroupsCount ?? 0) +
    (data?.summary.orphanRecordsCount ?? 0);

  return (
    <AdminLayout>
      <div className="flex items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-6 h-6 text-primary" />
          <h2 className="text-2xl font-serif font-bold text-foreground">Verification & cleanup</h2>
        </div>
        <button
          type="button"
          onClick={() => refetch()}
          disabled={isLoading}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border hover:bg-muted text-sm font-medium"
        >
          {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          Run verification
        </button>
      </div>

      <p className="text-sm text-muted-foreground mb-6">
        Run verification to detect duplicate people, organisations, records, and orphan records (references to missing
        entities). Use the cleanup actions to merge or delete as needed.
      </p>

      {isLoading && (
        <div className="py-12 flex flex-col items-center justify-center text-muted-foreground">
          <Loader2 className="w-10 h-10 animate-spin mb-4" />
          <p>Running verification...</p>
        </div>
      )}

      {isError && (
        <Card className="p-6 border-red-200 bg-red-50 dark:bg-red-950/30">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-6 h-6 text-red-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-semibold text-red-800 dark:text-red-100">Verification failed</h3>
              <p className="mt-1 text-sm text-red-700 dark:text-red-200">
                {error instanceof Error ? error.message : "Check the API is running and try again."}
              </p>
            </div>
          </div>
        </Card>
      )}

      {data && !isLoading && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
            <Card className="p-4">
              <div className="flex items-center gap-2 text-muted-foreground">
                <Users className="w-5 h-5" />
                <span className="text-sm font-medium">Duplicate people</span>
              </div>
              <div className="mt-2 text-2xl font-bold text-foreground">{data.summary.duplicatePeopleCount}</div>
            </Card>
            <Card className="p-4">
              <div className="flex items-center gap-2 text-muted-foreground">
                <Building2 className="w-5 h-5" />
                <span className="text-sm font-medium">Duplicate orgs</span>
              </div>
              <div className="mt-2 text-2xl font-bold text-foreground">{data.summary.duplicateOrgsCount}</div>
            </Card>
            <Card className="p-4">
              <div className="flex items-center gap-2 text-muted-foreground">
                <FileStack className="w-5 h-5" />
                <span className="text-sm font-medium">Duplicate record groups</span>
              </div>
              <div className="mt-2 text-2xl font-bold text-foreground">{data.summary.duplicateRecordGroupsCount}</div>
            </Card>
            <Card className="p-4">
              <div className="flex items-center gap-2 text-muted-foreground">
                <Unlink className="w-5 h-5" />
                <span className="text-sm font-medium">Orphan records</span>
              </div>
              <div className="mt-2 text-2xl font-bold text-foreground">{data.summary.orphanRecordsCount}</div>
            </Card>
          </div>

          {totalIssues === 0 && (
            <Card className="p-8 text-center">
              <ShieldCheck className="w-12 h-12 text-emerald-500 mx-auto mb-3" />
              <h3 className="font-semibold text-foreground">No issues found</h3>
              <p className="text-sm text-muted-foreground mt-1">Verification passed. No duplicates or orphan records detected.</p>
            </Card>
          )}

          {data.duplicatePeople.length > 0 && (
            <Card className="p-4 mb-6">
              <h3 className="font-semibold text-foreground flex items-center gap-2 mb-3">
                <Users className="w-5 h-5" />
                Duplicate people (same normalized name)
              </h3>
              <div className="space-y-3">
                {data.duplicatePeople.map((g, idx) => (
                  <div
                    key={`people-${idx}`}
                    className="flex flex-wrap items-center gap-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-900/50"
                  >
                    {g.ids.map((id, i) => (
                      <span key={id} className="inline-flex items-center gap-1">
                        <Link href={getPersonRoute(g.slugs[i])} className="text-sm font-medium text-primary hover:underline">
                          {g.names[i]}
                        </Link>
                        <span className="text-xs text-muted-foreground">(#{id})</span>
                      </span>
                    ))}
                    <span className="text-slate-300">|</span>
                    {g.ids.slice(1).map((mergeId) =>
                      mergePeoplePick?.keepId === g.ids[0] && mergePeoplePick?.mergeId === mergeId ? (
                        <span key={mergeId} className="flex items-center gap-2">
                          <span className="text-xs">Keep #{g.ids[0]}, merge #{mergeId}?</span>
                          <button
                            type="button"
                            onClick={() => mergePeopleMut.mutate({ keepId: g.ids[0], mergeId })}
                            disabled={mergePeopleMut.isPending}
                            className="px-2 py-1 rounded bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 disabled:opacity-50"
                          >
                            {mergePeopleMut.isPending ? "Merging…" : "Confirm"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setMergePeoplePick(null)}
                            className="text-xs text-muted-foreground hover:text-foreground"
                          >
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <button
                          key={mergeId}
                          type="button"
                          onClick={() => setMergePeoplePick({ keepId: g.ids[0], mergeId })}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border hover:bg-muted text-xs font-medium"
                        >
                          <Merge className="w-3 h-3" />
                          Merge #{mergeId} into #{g.ids[0]}
                        </button>
                      )
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {data.duplicateOrganisations.length > 0 && (
            <Card className="p-4 mb-6">
              <h3 className="font-semibold text-foreground flex items-center gap-2 mb-3">
                <Building2 className="w-5 h-5" />
                Duplicate organisations (same name or Companies House ID)
              </h3>
              <div className="space-y-3">
                {data.duplicateOrganisations.map((g, idx) => (
                  <div
                    key={`orgs-${idx}`}
                    className="flex flex-wrap items-center gap-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-900/50"
                  >
                    {g.ids.map((id, i) => (
                      <span key={id} className="inline-flex items-center gap-1">
                        <Link
                          href={getOrganisationRoute(g.slugs[i])}
                          className="text-sm font-medium text-primary hover:underline"
                        >
                          {g.names[i]}
                        </Link>
                        <span className="text-xs text-muted-foreground">(#{id})</span>
                      </span>
                    ))}
                    <span className="text-slate-300">|</span>
                    {g.ids.slice(1).map((mergeId) =>
                      mergeOrgsPick?.keepId === g.ids[0] && mergeOrgsPick?.mergeId === mergeId ? (
                        <span key={mergeId} className="flex items-center gap-2">
                          <span className="text-xs">Keep #{g.ids[0]}, merge #{mergeId}?</span>
                          <button
                            type="button"
                            onClick={() => mergeOrgsMut.mutate({ keepId: g.ids[0], mergeId })}
                            disabled={mergeOrgsMut.isPending}
                            className="px-2 py-1 rounded bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 disabled:opacity-50"
                          >
                            {mergeOrgsMut.isPending ? "Merging…" : "Confirm"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setMergeOrgsPick(null)}
                            className="text-xs text-muted-foreground hover:text-foreground"
                          >
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <button
                          key={mergeId}
                          type="button"
                          onClick={() => setMergeOrgsPick({ keepId: g.ids[0], mergeId })}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border hover:bg-muted text-xs font-medium"
                        >
                          <Merge className="w-3 h-3" />
                          Merge #{mergeId} into #{g.ids[0]}
                        </button>
                      )
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {data.duplicateRecords.length > 0 && (
            <Card className="p-4 mb-6">
              <h3 className="font-semibold text-foreground flex items-center gap-2 mb-3">
                <FileStack className="w-5 h-5" />
                Duplicate records (same type, title, amount, source, and EC ref when set)
              </h3>
              <p className="text-sm text-muted-foreground mb-3">
                Compare two rows side-by-side, then edit titles or EC refs if they are not true duplicates. Records with
                approved review status cannot be deleted from here — resolve by editing or disputing instead.
              </p>
              <div className="space-y-3">
                {data.duplicateRecords.map((g, idx) => (
                  <div
                    key={`rec-${idx}`}
                    className="flex flex-wrap items-center gap-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-900/50"
                  >
                    <Badge variant="neutral">{formatRecordTypeLabel(g.recordType)}</Badge>
                    <span className="text-sm font-medium truncate max-w-[300px]">{g.title}</span>
                    {g.amount && <span className="text-xs text-muted-foreground">{formatMoney(g.amount)}</span>}
                    {g.ecRef != null && g.ecRef !== "" && (
                      <span className="text-xs font-mono text-muted-foreground" title="EC ref">
                        EC {g.ecRef}
                      </span>
                    )}
                    {g.ecRef == null && <span className="text-xs text-amber-700 dark:text-amber-400">no EC ref (legacy)</span>}
                    <span className="text-xs text-muted-foreground">×{g.count}</span>
                    <span className="text-slate-300">|</span>
                    {recordGroupPick?.keepId === g.recordIds[0] ? (
                      <span className="flex items-center gap-2">
                        <span className="text-xs">Keep #{g.recordIds[0]}, delete {g.recordIds.length - 1} others?</span>
                        <button
                          type="button"
                          onClick={() =>
                            deleteDupRecordsMut.mutate({
                              keepId: g.recordIds[0],
                              deleteIds: g.recordIds,
                            })
                          }
                          disabled={deleteDupRecordsMut.isPending}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-600 text-white text-xs font-medium hover:bg-red-700 disabled:opacity-50"
                        >
                          <Trash2 className="w-3 h-3" />
                          {deleteDupRecordsMut.isPending ? "Deleting…" : "Confirm delete"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setRecordGroupPick(null)}
                          className="text-xs text-muted-foreground hover:text-foreground"
                        >
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setRecordGroupPick({ keepId: g.recordIds[0], deleteIds: g.recordIds })}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border hover:bg-muted text-xs font-medium"
                      >
                        <Trash2 className="w-3 h-3" />
                        Keep first, delete {g.recordIds.length - 1}
                      </button>
                    )}
                    <span className="text-xs text-muted-foreground">
                      Records: {g.recordIds.map((id, i) => (
                        <React.Fragment key={id}>
                          {i > 0 && ", "}
                          <Link href={getRecordRoute(id)} className="hover:underline">
                            #{id}
                          </Link>
                        </React.Fragment>
                      ))}
                    </span>
                    {g.recordIds.length >= 2 && (
                      <>
                        <Link href="/admin/records/compare" className="text-xs font-medium text-primary hover:underline">
                          Compare (search)
                        </Link>
                        <button
                          type="button"
                          disabled={dismissPairMut.isPending}
                          onClick={() =>
                            dismissPairMut.mutate({ a: g.recordIds[0]!, b: g.recordIds[1]! })
                          }
                          className="text-xs font-medium text-slate-600 hover:underline disabled:opacity-50"
                        >
                          {dismissPairMut.isPending ? "…" : "Not duplicates (first pair)"}
                        </button>
                      </>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {data.orphanRecords.length > 0 && (
            <Card className="p-4 mb-6">
              <h3 className="font-semibold text-foreground flex items-center gap-2 mb-3">
                <Unlink className="w-5 h-5" />
                Orphan records (missing person/org/APPG reference)
              </h3>
              <div className="space-y-2">
                {data.orphanRecords.map((r) => (
                  <div
                    key={r.recordId}
                    className="flex flex-wrap items-center gap-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30"
                  >
                    <Badge variant="warning">{formatRecordTypeLabel(r.recordType)}</Badge>
                    <span className="text-sm truncate max-w-[250px]">{r.title}</span>
                    <span className="text-xs text-muted-foreground">
                      Missing {r.issue} #{r.missingId}
                    </span>
                    <Link href={getRecordRoute(r.recordId)} className="text-xs text-primary hover:underline">
                      View #{r.recordId}
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        if (confirm(`Delete orphan record #${r.recordId}?`)) {
                          deleteOrphanMut.mutate(r.recordId);
                        }
                      }}
                      disabled={deleteOrphanMut.isPending}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-600 text-white text-xs font-medium hover:bg-red-700 disabled:opacity-50"
                    >
                      <Trash2 className="w-3 h-3" />
                      Delete
                    </button>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </>
      )}
    </AdminLayout>
  );
}
