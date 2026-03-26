import { db } from "../index";
import { recordDuplicatePairDismissals } from "../schema/duplicate-dismissals";
import { eq, and, desc, count } from "drizzle-orm";

function normalizePair(a: number, b: number): { low: number; high: number } {
  return a < b ? { low: a, high: b } : { low: b, high: a };
}

export async function getDismissedDuplicatePairKeySet(): Promise<Set<string>> {
  const rows = await db
    .select({ low: recordDuplicatePairDismissals.recordIdLow, high: recordDuplicatePairDismissals.recordIdHigh })
    .from(recordDuplicatePairDismissals);
  const set = new Set<string>();
  for (const r of rows) {
    set.add(`${r.low}:${r.high}`);
  }
  return set;
}

export async function dismissDuplicateRecordPair(
  recordIdA: number,
  recordIdB: number,
  opts?: { note?: string | null; createdBy?: string | null },
): Promise<{ ok: boolean; error?: string }> {
  if (!Number.isFinite(recordIdA) || !Number.isFinite(recordIdB) || recordIdA <= 0 || recordIdB <= 0) {
    return { ok: false, error: "Invalid record ids" };
  }
  if (recordIdA === recordIdB) {
    return { ok: false, error: "Cannot dismiss a pair of the same record" };
  }
  const { low, high } = normalizePair(recordIdA, recordIdB);
  try {
    await db.insert(recordDuplicatePairDismissals).values({
      recordIdLow: low,
      recordIdHigh: high,
      note: opts?.note ?? null,
      createdBy: opts?.createdBy ?? null,
    });
    return { ok: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes("unique") || msg.includes("duplicate")) {
      return { ok: true };
    }
    return { ok: false, error: msg };
  }
}

export async function isDuplicatePairDismissed(recordIdA: number, recordIdB: number): Promise<boolean> {
  const { low, high } = normalizePair(recordIdA, recordIdB);
  const rows = await db
    .select({ id: recordDuplicatePairDismissals.id })
    .from(recordDuplicatePairDismissals)
    .where(and(eq(recordDuplicatePairDismissals.recordIdLow, low), eq(recordDuplicatePairDismissals.recordIdHigh, high)))
    .limit(1);
  return rows.length > 0;
}

export type DuplicatePairDismissalRow = {
  id: number;
  recordIdLow: number;
  recordIdHigh: number;
  note: string | null;
  createdBy: string | null;
  createdAt: string;
};

/** Paginated list for admin debugging (newest first). */
export async function listDuplicatePairDismissals(opts?: {
  page?: number;
  limit?: number;
}): Promise<{ rows: DuplicatePairDismissalRow[]; total: number; page: number; limit: number }> {
  const page = Math.max(1, opts?.page ?? 1);
  const limit = Math.min(500, Math.max(1, opts?.limit ?? 50));
  const offset = (page - 1) * limit;

  const [totalResult, rows] = await Promise.all([
    db.select({ c: count() }).from(recordDuplicatePairDismissals),
    db
      .select()
      .from(recordDuplicatePairDismissals)
      .orderBy(desc(recordDuplicatePairDismissals.createdAt))
      .limit(limit)
      .offset(offset),
  ]);

  return {
    rows: rows.map((r) => ({
      id: r.id,
      recordIdLow: r.recordIdLow,
      recordIdHigh: r.recordIdHigh,
      note: r.note,
      createdBy: r.createdBy,
      createdAt: r.createdAt.toISOString(),
    })),
    total: totalResult[0].c,
    page,
    limit,
  };
}
