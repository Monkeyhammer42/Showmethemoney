import { db } from "../index.js";
import { ingestionCursors } from "../schema/index.js";
import { eq, and } from "drizzle-orm";

export async function getIngestionCursor(
  sourceId: number,
  cursorKey: string,
): Promise<string | null> {
  const rows = await db
    .select({ cursorValue: ingestionCursors.cursorValue })
    .from(ingestionCursors)
    .where(and(eq(ingestionCursors.sourceId, sourceId), eq(ingestionCursors.cursorKey, cursorKey)))
    .limit(1);
  return rows[0]?.cursorValue ?? null;
}

export async function upsertIngestionCursor(
  sourceId: number,
  cursorKey: string,
  cursorValue: string,
): Promise<void> {
  const existing = await db
    .select({ id: ingestionCursors.id })
    .from(ingestionCursors)
    .where(and(eq(ingestionCursors.sourceId, sourceId), eq(ingestionCursors.cursorKey, cursorKey)))
    .limit(1);

  if (existing.length > 0) {
    await db
      .update(ingestionCursors)
      .set({ cursorValue, updatedAt: new Date() })
      .where(eq(ingestionCursors.id, existing[0].id));
    return;
  }

  await db.insert(ingestionCursors).values({
    sourceId,
    cursorKey,
    cursorValue,
  });
}
