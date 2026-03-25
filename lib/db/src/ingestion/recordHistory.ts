import { db } from "../index.js";
import { records, recordsHistory } from "../schema/index.js";
import { eq } from "drizzle-orm";

/** Append-only snapshot before mutating a `records` row (audit). */
export async function appendRecordHistorySnapshot(
  recordId: number,
  changeReason?: string,
): Promise<void> {
  const [row] = await db.select().from(records).where(eq(records.id, recordId)).limit(1);
  if (!row) return;
  const snapshot = JSON.parse(JSON.stringify(row)) as Record<string, unknown>;
  await db.insert(recordsHistory).values({
    recordId,
    snapshot,
    changeReason: changeReason ?? null,
  });
}
