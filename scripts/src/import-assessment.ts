/**
 * Lists rows that were not categorised into records, or failed during ingest,
 * for manual QA. Writes JSONL under scripts/.cache/import-uncategorised/
 *
 * Run: pnpm --filter @workspace/scripts import:assessment
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { db, pool } from "@workspace/db";
import { records, sources, sourceRecordsRaw, ingestionRunItems } from "@workspace/db";
import { and, desc, eq, isNull, sql } from "drizzle-orm";

import type { ApiInterest } from "./lib/rmfi-api-parse.js";
import { classifyRmfiInterest } from "./lib/rmfi-api-parse.js";

const OUT_DIR = join(process.cwd(), ".cache", "import-uncategorised");

function maxLines(): number {
  const n = parseInt(process.env.IMPORT_ASSESSMENT_MAX_LINES ?? "50000", 10);
  return Number.isFinite(n) && n > 0 ? n : 50000;
}

function appgHintLimit(): number {
  const n = parseInt(process.env.IMPORT_ASSESSMENT_APPG_HINT_LIMIT ?? "500", 10);
  return Number.isFinite(n) && n > 0 ? n : 500;
}

async function writeJsonl(filename: string, lines: unknown[]): Promise<string> {
  await mkdir(OUT_DIR, { recursive: true });
  const path = join(OUT_DIR, filename);
  const body = lines.map((o) => JSON.stringify(o)).join("\n") + (lines.length ? "\n" : "");
  await writeFile(path, body, "utf8");
  return path;
}

async function main() {
  console.log("Import assessment (uncategorised / failed rows)");
  console.log("==============================================");
  const cap = maxLines();
  console.log(`Output directory: ${OUT_DIR}`);
  console.log(`Max lines per DB-backed section: ${cap} (IMPORT_ASSESSMENT_MAX_LINES)`);

  const written: string[] = [];

  // --- RMFI: raw rows with no linked record (skipped by importer: no interest/travel record created)
  const rmfiUnlinked = await db
    .select({
      rawId: sourceRecordsRaw.id,
      rowIndex: sourceRecordsRaw.rowIndex,
      rawData: sourceRecordsRaw.rawData,
      sourceId: sourceRecordsRaw.sourceId,
    })
    .from(sourceRecordsRaw)
    .innerJoin(sources, eq(sources.id, sourceRecordsRaw.sourceId))
    .leftJoin(records, eq(records.rawSourceRowId, sourceRecordsRaw.id))
    .where(and(eq(sources.sourceType, "register_of_interests"), isNull(records.id)))
    .limit(cap);

  const rmfiLines: unknown[] = [];
  let rmfiMismatch = 0;
  for (const row of rmfiUnlinked) {
    let parsed: ApiInterest | null = null;
    let parseErr: string | undefined;
    try {
      parsed = row.rawData ? (JSON.parse(row.rawData) as ApiInterest) : null;
    } catch {
      parseErr = "invalid_json";
    }
    const classification = parsed
      ? classifyRmfiInterest(parsed)
      : { outcome: "skipped" as const, reason: parseErr ?? "empty_raw" };
    if (classification.outcome === "travel" || classification.outcome === "interest") {
      rmfiMismatch++;
    }
    rmfiLines.push({
      kind: "rmfi_raw_without_record",
      rawId: row.rawId,
      rowIndex: row.rowIndex,
      sourceId: row.sourceId,
      classification,
      parseErr,
      rawData: row.rawData,
    });
  }
  written.push(await writeJsonl("rmfi-raw-without-record.jsonl", rmfiLines));
  console.log(
    `\nRMFI raw rows with no linked record: ${rmfiUnlinked.length} (written)${rmfiMismatch ? `; WARNING: ${rmfiMismatch} classify as travel/interest but DB has no record — investigate` : ""}`,
  );

  // --- Electoral Commission: failed ingestion_run_items (linked to EC raw source)
  const ecFailed = await db
    .select({
      itemId: ingestionRunItems.id,
      runId: ingestionRunItems.runId,
      rowIndex: ingestionRunItems.rowIndex,
      errorMessage: ingestionRunItems.errorMessage,
      rawRowId: ingestionRunItems.rawRowId,
      rawData: sourceRecordsRaw.rawData,
    })
    .from(ingestionRunItems)
    .innerJoin(sourceRecordsRaw, eq(sourceRecordsRaw.id, ingestionRunItems.rawRowId))
    .innerJoin(sources, eq(sources.id, sourceRecordsRaw.sourceId))
    .where(and(eq(sources.sourceType, "electoral_commission"), eq(ingestionRunItems.status, "failed")))
    .orderBy(desc(ingestionRunItems.id))
    .limit(cap);

  const ecLines = ecFailed.map((r) => ({
    kind: "electoral_commission_failed_row",
    itemId: r.itemId,
    runId: r.runId,
    rowIndex: r.rowIndex,
    errorMessage: r.errorMessage,
    rawRowId: r.rawRowId,
    rawData: r.rawData,
  }));
  written.push(await writeJsonl("electoral-commission-failed.jsonl", ecLines));
  console.log(`Electoral Commission failed rows (from ingestion_run_items): ${ecFailed.length}`);

  // --- Heuristic: RMFI raw text that may mention APPG (for manual cross-check vs APPG importer)
  const hintLimit = appgHintLimit();
  const appgHintRows = await db.execute(sql`
    SELECT srr.id AS raw_id, srr.row_index, srr.raw_data
    FROM ${sourceRecordsRaw} srr
    INNER JOIN ${sources} s ON s.id = srr.source_id
    WHERE s.source_type = 'register_of_interests'
      AND srr.raw_data IS NOT NULL
      AND (
        srr.raw_data ILIKE '%APPG%'
        OR srr.raw_data ILIKE '%all-party%'
        OR srr.raw_data ILIKE '%all party%'
      )
    ORDER BY srr.id DESC
    LIMIT ${hintLimit}
  `);
  const appgHintLines: unknown[] = [];
  const hintRows = (appgHintRows.rows ?? []) as Array<Record<string, unknown>>;
  for (const r of hintRows) {
    appgHintLines.push({
      kind: "rmfi_text_appg_keyword_hint",
      rawId: r.raw_id,
      rowIndex: r.row_index,
      rawData: r.raw_data,
    });
  }
  written.push(await writeJsonl("rmfi-appg-keyword-hints.jsonl", appgHintLines));
  console.log(
    `RMFI rows with APPG / all-party text (heuristic, limit ${hintLimit}): ${appgHintLines.length}`,
  );

  console.log("\nFiles written:");
  for (const p of written) {
    console.log(`  - ${p}`);
  }
  console.log("\nAlso check (written by importers when applicable):");
  console.log(`  - ${join(OUT_DIR, "local-members-unmatched-council.jsonl")}`);
  console.log(`  - ${join(OUT_DIR, "local-planning-unmapped-sample.jsonl")}`);
  console.log("\nTip: set IMPORT_ASSESSMENT_MAX_LINES / IMPORT_ASSESSMENT_APPG_HINT_LIMIT to tune exports.");
}

main()
  .then(async () => {
    await pool.end();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("import-assessment failed:", err);
    await pool.end().catch(() => {});
    process.exit(1);
  });
