/**
 * Lists rows that were not categorised into records, or failed during ingest,
 * for manual QA. Writes JSONL under scripts/.cache/import-uncategorised/ or
 * scripts/.cache/import-runs/<IMPORT_ASSESSMENT_RUN_ID>/ when set.
 *
 * Run: pnpm --filter @workspace/scripts import:assessment
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { db, pool } from "@workspace/db";
import {
  records,
  sources,
  sourceRecordsRaw,
  ingestionRunItems,
  ingestionErrors,
} from "@workspace/db";
import { and, desc, eq, isNull, sql } from "drizzle-orm";

import type { ApiInterest } from "./lib/rmfi-api-parse.js";
import { classifyRmfiInterest } from "./lib/rmfi-api-parse.js";

function resolveOutDir(): string {
  const runId = process.env.IMPORT_ASSESSMENT_RUN_ID?.trim();
  if (runId) {
    return join(process.cwd(), ".cache", "import-runs", runId);
  }
  return join(process.cwd(), ".cache", "import-uncategorised");
}

function maxLines(): number {
  const n = parseInt(process.env.IMPORT_ASSESSMENT_MAX_LINES ?? "50000", 10);
  return Number.isFinite(n) && n > 0 ? n : 50000;
}

function appgHintLimit(): number {
  const n = parseInt(process.env.IMPORT_ASSESSMENT_APPG_HINT_LIMIT ?? "500", 10);
  return Number.isFinite(n) && n > 0 ? n : 500;
}

async function writeJsonl(outDir: string, filename: string, lines: unknown[]): Promise<string> {
  await mkdir(outDir, { recursive: true });
  const path = join(outDir, filename);
  const body = lines.map((o) => JSON.stringify(o)).join("\n") + (lines.length ? "\n" : "");
  await writeFile(path, body, "utf8");
  return path;
}

async function main() {
  const OUT_DIR = resolveOutDir();
  console.log("Import assessment (uncategorised / failed rows)");
  console.log("==============================================");
  const cap = maxLines();
  console.log(`Output directory: ${OUT_DIR}`);
  if (process.env.IMPORT_ASSESSMENT_RUN_ID?.trim()) {
    console.log(`(IMPORT_ASSESSMENT_RUN_ID namespaces output under .cache/import-runs/)`);
  }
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
  written.push(await writeJsonl(OUT_DIR, "rmfi-raw-without-record.jsonl", rmfiLines));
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
  written.push(await writeJsonl(OUT_DIR, "electoral-commission-failed.jsonl", ecLines));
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
  written.push(await writeJsonl(OUT_DIR, "rmfi-appg-keyword-hints.jsonl", appgHintLines));
  console.log(
    `RMFI rows with APPG / all-party text (heuristic, limit ${hintLimit}): ${appgHintLines.length}`,
  );

  // --- ingestion_errors (pipeline-level diagnostics)
  const ingErrRows = await db
    .select({
      id: ingestionErrors.id,
      runId: ingestionErrors.runId,
      sourceId: ingestionErrors.sourceId,
      rawRowId: ingestionErrors.rawRowId,
      recordReference: ingestionErrors.recordReference,
      errorType: ingestionErrors.errorType,
      severity: ingestionErrors.severity,
      message: ingestionErrors.message,
      payloadSnapshot: ingestionErrors.payloadSnapshot,
      createdAt: ingestionErrors.createdAt,
    })
    .from(ingestionErrors)
    .orderBy(desc(ingestionErrors.id))
    .limit(cap);

  const ingErrLines = ingErrRows.map((r) => ({ kind: "ingestion_error" as const, ...r }));
  written.push(await writeJsonl(OUT_DIR, "ingestion-errors.jsonl", ingErrLines));
  console.log(`ingestion_errors rows: ${ingErrRows.length}`);

  // --- Councils with no council_memberships (coverage gap)
  const councilNoMembers = await db.execute(sql`
    SELECT c.id AS council_id, c.slug, c.name, c.gss_code AS "gssCode"
    FROM councils c
    WHERE NOT EXISTS (SELECT 1 FROM council_memberships cm WHERE cm.council_id = c.id)
    ORDER BY c.id
    LIMIT ${cap}
  `);
  const councilGapLines = ((councilNoMembers.rows ?? []) as Array<Record<string, unknown>>).map((r) => ({
    kind: "council_without_memberships" as const,
    ...r,
  }));
  written.push(await writeJsonl(OUT_DIR, "councils-without-memberships.jsonl", councilGapLines));
  console.log(`Councils with zero memberships (cap ${cap}): ${councilGapLines.length}`);

  // --- MPs (parliament_member_id set) with no local council membership row
  const mpNoLocal = await db.execute(sql`
    SELECT p.id AS person_id, p.slug, p.name, p.parliament_member_id AS "parliamentMemberId"
    FROM people p
    WHERE p.parliament_member_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM council_memberships cm WHERE cm.person_id = p.id)
    ORDER BY p.id
    LIMIT ${cap}
  `);
  const mpLines = ((mpNoLocal.rows ?? []) as Array<Record<string, unknown>>).map((r) => ({
    kind: "mp_without_local_membership" as const,
    ...r,
  }));
  written.push(await writeJsonl(OUT_DIR, "mps-without-local-membership.jsonl", mpLines));
  console.log(`People with parliament_member_id but no council_membership (cap ${cap}): ${mpLines.length}`);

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
