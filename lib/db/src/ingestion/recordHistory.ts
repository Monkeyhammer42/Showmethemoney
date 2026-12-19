import { db } from "../index.js";
import { records, recordsHistory } from "../schema/index.js";
import { eq } from "drizzle-orm";

/** Fields that only say when a row was touched: a change to these alone is not worth a copy. */
const TOUCH_ONLY = new Set(["updatedAt", "lastSeenAt", "createdAt", "rawSourceRowId"]);

const norm = (v: unknown): string | null => {
  if (v == null) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString();
  const s = String(v).trim();
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) && /^-?[\d.]+$/.test(s) ? String(n) : s;
};

/**
 * True when applying `next` would replace a value the row already holds with a different value.
 * Filling or clearing a field, or writing the same value again, is not a change worth keeping a copy of.
 */
export function changesExistingValue(row: Record<string, unknown>, next: Record<string, unknown>): boolean {
  for (const [k, v] of Object.entries(next)) {
    if (TOUCH_ONLY.has(k) || v === undefined) continue;
    const before = norm(row[k]);
    const after = norm(v);
    // Imports often clear a link and set it again a moment later, so only a value replaced by a
    // different value counts.
    if (before == null || after == null) continue;
    if (before !== after) return true;
  }
  return false;
}

/**
 * Append-only copy of a `records` row before it is changed (audit).
 * With `next`, the copy is only kept when a value the row already holds would change.
 */
export async function appendRecordHistorySnapshot(
  recordId: number,
  changeReason?: string,
  next?: Record<string, unknown>,
): Promise<void> {
  const [row] = await db.select().from(records).where(eq(records.id, recordId)).limit(1);
  if (!row) return;
  if (next && !changesExistingValue(row as Record<string, unknown>, next)) return;
  const snapshot = JSON.parse(JSON.stringify(row)) as Record<string, unknown>;
  await db.insert(recordsHistory).values({
    recordId,
    snapshot,
    changeReason: changeReason ?? null,
  });
}
