/**
 * One-off: populate records.ec_ref from source_records_raw for Electoral Commission imports.
 * Run: pnpm --filter @workspace/scripts exec tsx ./src/backfill-ec-ref.ts
 */
import { db } from "@workspace/db";
import { records, sources, sourceRecordsRaw } from "@workspace/db/schema";
import { eq, and, isNull, isNotNull, inArray } from "drizzle-orm";
import { extractEcRefFromEcCsvRow } from "@workspace/db/ingestion/ecRef";

async function main() {
  const ecSources = await db
    .select({ id: sources.id })
    .from(sources)
    .where(eq(sources.sourceType, "electoral_commission"));

  const sourceIds = ecSources.map((s) => s.id);
  if (sourceIds.length === 0) {
    console.log("No electoral_commission sources found.");
    return;
  }

  const rows = await db
    .select({
      recordId: records.id,
      rawData: sourceRecordsRaw.rawData,
    })
    .from(records)
    .innerJoin(sourceRecordsRaw, eq(records.rawSourceRowId, sourceRecordsRaw.id))
    .where(and(inArray(records.sourceId, sourceIds), isNull(records.ecRef), isNotNull(records.rawSourceRowId)));

  let updated = 0;
  for (const row of rows) {
    try {
      const parsed = JSON.parse(String(row.rawData ?? "{}")) as Record<string, string>;
      const norm: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        const nk = k.trim().toLowerCase().replace(/\s+/g, "");
        norm[nk] = v;
      }
      const ecRef = extractEcRefFromEcCsvRow(norm);
      if (!ecRef) continue;
      await db.update(records).set({ ecRef, updatedAt: new Date() }).where(eq(records.id, row.recordId));
      updated++;
    } catch {
      /* skip bad JSON */
    }
  }
  console.log(`Backfill complete. Updated ${updated} record(s).`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
