import { db } from "../index";
import { sourceWatchlist, ingestionRuns, ingestionRunItems } from "../schema/ingestion";
import { sources, type Source } from "../schema/sources";
import { records } from "../schema/records";
import { eq, and, desc, sql, count, isNotNull, isNull } from "drizzle-orm";

type EntityType = "person" | "organisation" | "appg";

export type WatchlistDriftEntry = {
  watchlistId: number;
  watchlistName: string;
  sourceType: string;
  isActive: boolean;
  lastCheckedAt: string | null;
  lastRunAt: string | null;
  daysStale: number | null;
  lastRecordsCreated: number | null;
  lastRunStatus: string | null;
};

export async function getWatchlistDrift(opts?: { limit?: number }): Promise<{ entries: WatchlistDriftEntry[] }> {
  const limit = opts?.limit ?? 10;
  const activeWatchlists = await db
    .select()
    .from(sourceWatchlist)
    .where(and(eq(sourceWatchlist.isActive, true), isNotNull(sourceWatchlist.id)))
    .limit(200);

  const now = Date.now();

  const entries: WatchlistDriftEntry[] = [];
  for (const w of activeWatchlists) {
    const lastRun = await db
      .select({
        startedAt: ingestionRuns.startedAt,
        completedAt: ingestionRuns.completedAt,
        status: ingestionRuns.status,
        recordsCreated: ingestionRuns.recordsCreated,
      })
      .from(ingestionRuns)
      .where(eq(ingestionRuns.watchlistId, w.id))
      .orderBy(desc(ingestionRuns.completedAt))
      .limit(1);

    const run = lastRun[0];
    const lastAt = (run?.completedAt ?? run?.startedAt ?? w.lastCheckedAt ?? w.updatedAt) as Date | null | undefined;
    const lastAtIso = lastAt ? new Date(lastAt).toISOString() : null;
    const daysStale = lastAt ? Math.round((now - new Date(lastAt).getTime()) / (1000 * 60 * 60 * 24)) : null;

    entries.push({
      watchlistId: w.id,
      watchlistName: w.name,
      sourceType: w.sourceType,
      isActive: w.isActive,
      lastCheckedAt: w.lastCheckedAt ? w.lastCheckedAt.toISOString() : null,
      lastRunAt: run?.completedAt ? run.completedAt.toISOString() : run?.startedAt ? run.startedAt.toISOString() : null,
      daysStale,
      lastRecordsCreated: run?.recordsCreated ?? null,
      lastRunStatus: run?.status ?? null,
    });
  }

  entries.sort((a, b) => (b.daysStale ?? -1) - (a.daysStale ?? -1));
  return { entries: entries.slice(0, limit) };
}

export type SourceCoverageMatrixRow = { sourceType: string; recordType: string; recordCount: number };

export async function getSourceCoverage(opts?: { limitSources?: number }): Promise<{ rows: SourceCoverageMatrixRow[] }> {
  const rows = await db
    .select({
      sourceType: sources.sourceType,
      recordType: records.recordType,
      recordCount: sql<number>`count(*)`.as("recordCount"),
    })
    .from(records)
    .innerJoin(sources, eq(records.sourceId, sources.id))
    .groupBy(sources.sourceType, records.recordType)
    .orderBy(desc(sql`count(*)`))
    .limit(50);

  return { rows };
}

export type PossibleDuplicateGroup = {
  recordType: string;
  title: string;
  amount: string | null;
  sourceId: number;
  ecRef: string | null;
  count: number;
  exampleRecordIds: number[];
};

export async function getPossibleDuplicates(opts?: { limit?: number }): Promise<{ duplicates: PossibleDuplicateGroup[] }> {
  const limit = opts?.limit ?? 15;

  const dupKeys = await db
    .select({
      recordType: records.recordType,
      title: records.title,
      amount: records.amount,
      sourceId: records.sourceId,
      ecRef: records.ecRef,
      count: count().as("count"),
    })
    .from(records)
    .groupBy(records.recordType, records.title, records.amount, records.sourceId, records.ecRef)
    .having(sql`count(*) > 1`)
    .orderBy(desc(sql`count(*)`))
    .limit(limit);

  const duplicates: PossibleDuplicateGroup[] = [];
  for (const k of dupKeys) {
    const base = and(
      eq(records.recordType, k.recordType as any),
      eq(records.title, k.title),
      eq(records.sourceId, k.sourceId as any),
      k.ecRef == null ? isNull(records.ecRef) : eq(records.ecRef, k.ecRef),
    );
    const amountClause = k.amount == null ? isNull(records.amount) : eq(records.amount, k.amount);
    const ids = await db
      .select({ id: records.id })
      .from(records)
      .where(and(base, amountClause))
      .limit(6);
    duplicates.push({
      recordType: String(k.recordType),
      title: k.title,
      amount: k.amount ? String(k.amount) : null,
      sourceId: Number(k.sourceId),
      ecRef: k.ecRef != null ? String(k.ecRef) : null,
      count: Number((k as any).count ?? ids.length),
      exampleRecordIds: ids.map((x) => x.id),
    });
  }

  return { duplicates };
}

export type RecordHistoryItem = {
  ingestionRunId: number;
  status: string;
  createdAt: string;
  rawRowId: number | null;
  rawDataSnippet: string | null;
  errorMessage: string | null;
};

export async function getRecordHistory(recordId: number, opts?: { maxItems?: number }): Promise<{ recordId: number; items: RecordHistoryItem[] } | null> {
  const maxItems = opts?.maxItems ?? 12;
  const rows = await db
    .select({
      runId: ingestionRuns.id,
      runStatus: ingestionRuns.status,
      createdAt: ingestionRunItems.createdAt,
      rawRowId: ingestionRunItems.rawRowId,
      rawData: ingestionRunItems.rawData,
      itemStatus: ingestionRunItems.status,
      errorMessage: ingestionRunItems.errorMessage,
    })
    .from(ingestionRunItems)
    .innerJoin(ingestionRuns, eq(ingestionRunItems.runId, ingestionRuns.id))
    .where(eq(ingestionRunItems.recordId, recordId))
    .orderBy(desc(ingestionRunItems.createdAt))
    .limit(maxItems);

  if (!rows.length) return { recordId, items: [] };

  const items = rows.map((r) => {
    const rawData = r.rawData ? String(r.rawData) : null;
    const truncated = rawData && rawData.length > 800;
    return {
      ingestionRunId: r.runId,
      status: r.itemStatus,
      createdAt: r.createdAt.toISOString(),
      rawRowId: r.rawRowId ?? null,
      rawDataSnippet: rawData ? (truncated ? `${rawData.slice(0, 800)}\n... (truncated)` : rawData) : null,
      errorMessage: r.errorMessage ?? null,
    };
  });

  return { recordId, items };
}

