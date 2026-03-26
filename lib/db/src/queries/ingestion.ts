import { db } from "../index";
import { sourceWatchlist, ingestionRuns, ingestionRunItems } from "../schema/ingestion";
import { sources, sourceRecordsRaw } from "../schema/sources";
import { eq, desc, count, sql, and, isNull } from "drizzle-orm";

export type IngestionStatus = "pending" | "running" | "completed" | "failed";

export type IngestionRunSummary = {
  id: number;
  watchlistId: number | null;
  watchlistName: string | null;
  sourceId: number | null;
  sourceName: string | null;
  status: string;
  startedAt: string | null;
  completedAt: string | null;
  recordsCreated: number;
  recordsUpdated: number;
  recordsErrored: number;
  errorMessage: string | null;
  createdAt: string;
};

export type IngestionRunDetail = IngestionRunSummary & {
  items: IngestionRunItemSummary[];
};

export type IngestionRunItemSummary = {
  id: number;
  rowIndex: number | null;
  recordId: number | null;
  rawRowId: number | null;
  /** Raw CSV/API row JSON when stored on the item or linked source row. */
  rawData: string | null;
  status: string;
  errorMessage: string | null;
  createdAt: string;
};

export type WatchlistEntry = {
  id: number;
  name: string;
  url: string;
  sourceType: string;
  checkFrequency: string;
  isActive: boolean;
  lastCheckedAt: string | null;
  lastContentHash: string | null;
  createdAt: string;
};

export type IngestionRunsResult = {
  runs: IngestionRunSummary[];
  total: number;
  page: number;
  limit: number;
};

export async function getWatchlistEntries(): Promise<WatchlistEntry[]> {
  const rows = await db
    .select()
    .from(sourceWatchlist)
    .where(isNull(sourceWatchlist.deletedAt))
    .orderBy(desc(sourceWatchlist.createdAt));

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    url: r.url,
    sourceType: r.sourceType,
    checkFrequency: r.checkFrequency,
    isActive: r.isActive,
    lastCheckedAt: r.lastCheckedAt ? r.lastCheckedAt.toISOString() : null,
    lastContentHash: r.lastContentHash,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function createWatchlistEntry(data: {
  name: string;
  url: string;
  sourceType: WatchlistEntry["sourceType"];
  checkFrequency?: WatchlistEntry["checkFrequency"];
  isActive?: boolean;
}): Promise<WatchlistEntry> {
  const [row] = await db
    .insert(sourceWatchlist)
    .values({
      name: data.name,
      url: data.url,
      sourceType: data.sourceType as never,
      checkFrequency: (data.checkFrequency ?? "daily") as never,
      isActive: data.isActive ?? true,
    })
    .returning();

  return {
    id: row.id,
    name: row.name,
    url: row.url,
    sourceType: row.sourceType,
    checkFrequency: row.checkFrequency,
    isActive: row.isActive,
    lastCheckedAt: row.lastCheckedAt ? row.lastCheckedAt.toISOString() : null,
    lastContentHash: row.lastContentHash,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function updateWatchlistEntry(
  id: number,
  update: {
    name?: string;
    url?: string;
    sourceType?: WatchlistEntry["sourceType"];
    checkFrequency?: WatchlistEntry["checkFrequency"];
    isActive?: boolean;
  }
): Promise<WatchlistEntry | null> {
  const [row] = await db
    .update(sourceWatchlist)
    .set({
      ...(update.name !== undefined && { name: update.name }),
      ...(update.url !== undefined && { url: update.url }),
      ...(update.sourceType !== undefined && { sourceType: update.sourceType as never }),
      ...(update.checkFrequency !== undefined && { checkFrequency: update.checkFrequency as never }),
      ...(update.isActive !== undefined && { isActive: update.isActive }),
      updatedAt: new Date(),
    })
    .where(eq(sourceWatchlist.id, id))
    .returning();

  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    sourceType: row.sourceType,
    checkFrequency: row.checkFrequency,
    isActive: row.isActive,
    lastCheckedAt: row.lastCheckedAt ? row.lastCheckedAt.toISOString() : null,
    lastContentHash: row.lastContentHash,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function getIngestionRuns(opts: {
  page?: number;
  limit?: number;
}): Promise<IngestionRunsResult> {
  const page = opts.page ?? 1;
  const limit = opts.limit ?? 20;
  const offset = (page - 1) * limit;

  const [totalResult, rows] = await Promise.all([
    db.select({ count: count() }).from(ingestionRuns),
    db
      .select({
        id: ingestionRuns.id,
        watchlistId: ingestionRuns.watchlistId,
        watchlistName: sourceWatchlist.name,
        sourceId: ingestionRuns.sourceId,
        sourceName: sources.name,
        status: ingestionRuns.status,
        startedAt: ingestionRuns.startedAt,
        completedAt: ingestionRuns.completedAt,
        recordsCreated: ingestionRuns.recordsCreated,
        recordsUpdated: ingestionRuns.recordsUpdated,
        recordsErrored: ingestionRuns.recordsErrored,
        errorMessage: ingestionRuns.errorMessage,
        createdAt: ingestionRuns.createdAt,
      })
      .from(ingestionRuns)
      .leftJoin(sourceWatchlist, eq(ingestionRuns.watchlistId, sourceWatchlist.id))
      .leftJoin(sources, eq(ingestionRuns.sourceId, sources.id))
      .orderBy(desc(ingestionRuns.createdAt))
      .limit(limit)
      .offset(offset),
  ]);

  return {
    runs: rows.map((r) => ({
      id: r.id,
      watchlistId: r.watchlistId,
      watchlistName: r.watchlistName,
      sourceId: r.sourceId,
      sourceName: r.sourceName,
      status: r.status,
      startedAt: r.startedAt ? r.startedAt.toISOString() : null,
      completedAt: r.completedAt ? r.completedAt.toISOString() : null,
      recordsCreated: r.recordsCreated,
      recordsUpdated: r.recordsUpdated,
      recordsErrored: r.recordsErrored,
      errorMessage: r.errorMessage,
      createdAt: r.createdAt.toISOString(),
    })),
    total: totalResult[0].count,
    page,
    limit,
  };
}

export async function getIngestionRunDetail(id: number): Promise<IngestionRunDetail | null> {
  const rows = await db
    .select({
      id: ingestionRuns.id,
      watchlistId: ingestionRuns.watchlistId,
      watchlistName: sourceWatchlist.name,
      sourceId: ingestionRuns.sourceId,
      sourceName: sources.name,
      status: ingestionRuns.status,
      startedAt: ingestionRuns.startedAt,
      completedAt: ingestionRuns.completedAt,
      recordsCreated: ingestionRuns.recordsCreated,
      recordsUpdated: ingestionRuns.recordsUpdated,
      recordsErrored: ingestionRuns.recordsErrored,
      errorMessage: ingestionRuns.errorMessage,
      createdAt: ingestionRuns.createdAt,
    })
    .from(ingestionRuns)
    .leftJoin(sourceWatchlist, eq(ingestionRuns.watchlistId, sourceWatchlist.id))
    .leftJoin(sources, eq(ingestionRuns.sourceId, sources.id))
    .where(eq(ingestionRuns.id, id))
    .limit(1);

  if (rows.length === 0) return null;
  const r = rows[0];

  const itemRows = await db
    .select({
      id: ingestionRunItems.id,
      rowIndex: ingestionRunItems.rowIndex,
      recordId: ingestionRunItems.recordId,
      rawRowId: ingestionRunItems.rawRowId,
      itemRaw: ingestionRunItems.rawData,
      sourceRaw: sourceRecordsRaw.rawData,
      status: ingestionRunItems.status,
      errorMessage: ingestionRunItems.errorMessage,
      createdAt: ingestionRunItems.createdAt,
    })
    .from(ingestionRunItems)
    .leftJoin(sourceRecordsRaw, eq(ingestionRunItems.rawRowId, sourceRecordsRaw.id))
    .where(eq(ingestionRunItems.runId, id))
    .orderBy(ingestionRunItems.rowIndex);

  return {
    id: r.id,
    watchlistId: r.watchlistId,
    watchlistName: r.watchlistName,
    sourceId: r.sourceId,
    sourceName: r.sourceName,
    status: r.status,
    startedAt: r.startedAt ? r.startedAt.toISOString() : null,
    completedAt: r.completedAt ? r.completedAt.toISOString() : null,
    recordsCreated: r.recordsCreated,
    recordsUpdated: r.recordsUpdated,
    recordsErrored: r.recordsErrored,
    errorMessage: r.errorMessage,
    createdAt: r.createdAt.toISOString(),
    items: itemRows.map((i) => ({
      id: i.id,
      rowIndex: i.rowIndex,
      recordId: i.recordId,
      rawRowId: i.rawRowId,
      rawData: i.itemRaw ?? i.sourceRaw ?? null,
      status: i.status,
      errorMessage: i.errorMessage,
      createdAt: i.createdAt.toISOString(),
    })),
  };
}


export async function createIngestionRun(data: {
  watchlistId?: number;
  sourceId?: number;
}): Promise<{ id: number }> {
  const [run] = await db
    .insert(ingestionRuns)
    .values({
      watchlistId: data.watchlistId ?? null,
      sourceId: data.sourceId ?? null,
      status: "pending",
    })
    .returning({ id: ingestionRuns.id });
  return run;
}

export async function updateIngestionRunStatus(
  id: number,
  update: {
    status: IngestionStatus;
    startedAt?: Date;
    completedAt?: Date;
    recordsCreated?: number;
    recordsUpdated?: number;
    recordsErrored?: number;
    errorMessage?: string;
  }
): Promise<void> {
  await db
    .update(ingestionRuns)
    .set({
      status: update.status,
      ...(update.startedAt !== undefined && { startedAt: update.startedAt }),
      ...(update.completedAt !== undefined && { completedAt: update.completedAt }),
      ...(update.recordsCreated !== undefined && { recordsCreated: update.recordsCreated }),
      ...(update.recordsUpdated !== undefined && { recordsUpdated: update.recordsUpdated }),
      ...(update.recordsErrored !== undefined && { recordsErrored: update.recordsErrored }),
      ...(update.errorMessage !== undefined && { errorMessage: update.errorMessage }),
    })
    .where(eq(ingestionRuns.id, id));
}

export async function createIngestionRunItem(data: {
  runId: number;
  rawRowId?: number | null;
  rowIndex?: number | null;
  rawData?: string;
  recordId?: number | null;
  status: IngestionStatus;
  errorMessage?: string;
}): Promise<{ id: number }> {
  const [item] = await db
    .insert(ingestionRunItems)
    .values({
      runId: data.runId,
      rawRowId: data.rawRowId ?? null,
      rowIndex: data.rowIndex ?? null,
      rawData: data.rawData ?? null,
      recordId: data.recordId ?? null,
      status: data.status,
      errorMessage: data.errorMessage ?? null,
    })
    .returning({ id: ingestionRunItems.id });
  return item;
}

export async function getWatchlistEntry(id: number): Promise<WatchlistEntry | null> {
  const rows = await db
    .select()
    .from(sourceWatchlist)
    .where(and(eq(sourceWatchlist.id, id), isNull(sourceWatchlist.deletedAt)))
    .limit(1);
  if (rows.length === 0) return null;
  const r = rows[0];
  return {
    id: r.id,
    name: r.name,
    url: r.url,
    sourceType: r.sourceType,
    checkFrequency: r.checkFrequency,
    isActive: r.isActive,
    lastCheckedAt: r.lastCheckedAt ? r.lastCheckedAt.toISOString() : null,
    lastContentHash: r.lastContentHash,
    createdAt: r.createdAt.toISOString(),
  };
}

export async function deleteWatchlistEntry(id: number): Promise<WatchlistEntry | null> {
  const [row] = await db
    .update(sourceWatchlist)
    .set({
      isActive: false,
      deletedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(and(eq(sourceWatchlist.id, id), isNull(sourceWatchlist.deletedAt)))
    .returning();

  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    sourceType: row.sourceType,
    checkFrequency: row.checkFrequency,
    isActive: row.isActive,
    lastCheckedAt: row.lastCheckedAt ? row.lastCheckedAt.toISOString() : null,
    lastContentHash: row.lastContentHash,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function updateWatchlistLastChecked(
  id: number,
  contentHash: string
): Promise<void> {
  await db
    .update(sourceWatchlist)
    .set({
      lastCheckedAt: new Date(),
      lastContentHash: contentHash,
      updatedAt: new Date(),
    })
    .where(eq(sourceWatchlist.id, id));
}
