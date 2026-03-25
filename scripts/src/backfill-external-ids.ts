/**
 * Backfill records.external_id / external_id_type for RMFI rows from raw JSON (Parliament interest.id).
 * Run after deploying the external-id columns. Safe to re-run (idempotent updates).
 */
import { db, records, sourceRecordsRaw, sources } from "@workspace/db";
import { eq, and, isNull, inArray } from "drizzle-orm";
import { pool } from "./pipeline.js";

async function main() {
  const rows = await db
    .select({
      recordId: records.id,
      rawData: sourceRecordsRaw.rawData,
      sourceId: records.sourceId,
    })
    .from(records)
    .innerJoin(sourceRecordsRaw, eq(records.rawSourceRowId, sourceRecordsRaw.id))
    .innerJoin(sources, eq(records.sourceId, sources.id))
    .where(
      and(
        eq(sources.sourceType, "register_of_interests"),
        isNull(records.externalId),
        inArray(records.recordType, ["interest", "travel"]),
      ),
    );

  let updated = 0;
  let skipped = 0;
  for (const row of rows) {
    if (!row.rawData) {
      skipped++;
      continue;
    }
    try {
      const parsed = JSON.parse(row.rawData) as { id?: number };
      if (parsed.id == null) {
        skipped++;
        continue;
      }
      await db
        .update(records)
        .set({
          externalIdType: "rmfi_interest_id",
          externalId: String(parsed.id),
          parseVersion: "rmfi_v1",
          updatedAt: new Date(),
        })
        .where(eq(records.id, row.recordId));
      updated++;
    } catch {
      skipped++;
    }
  }

  console.log(`Backfill RMFI external ids: updated=${updated} skipped=${skipped}`);
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
