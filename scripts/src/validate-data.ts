/**
 * Full data validation: verification report (duplicates, orphans) + extended integrity checks.
 *
 * Run from repo root: pnpm run validate:data
 * Exit code: 0 = pass, 1 = failing checks (orphans, duplicate record groups, broken external-id keys, etc.)
 *
 * Optional:
 *   VALIDATE_STRICT=1  — also fail on duplicate people/org groups (merge candidates)
 *   VALIDATE_JSON=1    — print a single JSON summary line at the end (stderr for humans stays on stdout)
 */
import { db, pool } from "@workspace/db";
import { runVerification } from "@workspace/db/queries";
import { sql } from "drizzle-orm";

type Row = Record<string, unknown>;

function n(v: unknown): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

async function main() {
  const strict = process.env.VALIDATE_STRICT === "1";
  const asJson = process.env.VALIDATE_JSON === "1";

  console.log("Data validation (full)");
  console.log("======================\n");

  const report = await runVerification({
    limitPeople: 100,
    limitOrgs: 100,
    limitRecordGroups: 50,
    limitOrphans: 200,
  });

  console.log("1) Verification summary (lib/db runVerification)");
  console.log(`   Duplicate people groups:     ${report.summary.duplicatePeopleCount}`);
  console.log(`   Duplicate organisation groups: ${report.summary.duplicateOrgsCount}`);
  console.log(`   Duplicate record groups:     ${report.summary.duplicateRecordGroupsCount}`);
  console.log(`   Orphan records (bad FKs):    ${report.summary.orphanRecordsCount}`);

  if (report.duplicatePeople.length > 0 && report.duplicatePeople.length <= 5) {
    console.log("   Sample duplicate people:", JSON.stringify(report.duplicatePeople.slice(0, 3)));
  }
  if (report.duplicateRecords.length > 0 && report.duplicateRecords.length <= 5) {
    console.log("   Sample duplicate records:", JSON.stringify(report.duplicateRecords.slice(0, 2)));
  }
  if (report.orphanRecords.length > 0 && report.orphanRecords.length <= 8) {
    console.log("   Orphans:", JSON.stringify(report.orphanRecords.slice(0, 5)));
  }

  console.log("\n2) External id integrity (should be empty if unique index holds)");
  const extDup = await db.execute(sql`
    SELECT source_id, external_id_type, external_id, COUNT(*)::int AS c,
           array_agg(id ORDER BY id) AS record_ids
    FROM records
    WHERE external_id IS NOT NULL AND trim(external_id) <> ''
      AND external_id_type IS NOT NULL AND trim(external_id_type) <> ''
    GROUP BY source_id, external_id_type, external_id
    HAVING COUNT(*) > 1
    LIMIT 50
  `);
  const extRows = (extDup.rows ?? []) as Row[];
  console.log(`   Duplicate (source_id, external_id_type, external_id) groups: ${extRows.length}`);
  if (extRows.length > 0) {
    console.log("   ", JSON.stringify(extRows.slice(0, 5)));
  }

  console.log("\n3) External id coverage (rows that should have keys after backfill)");
  const cov = await db.execute(sql`
    SELECT
      (SELECT COUNT(*)::int FROM records r
        INNER JOIN sources s ON s.id = r.source_id
        WHERE s.source_type = 'register_of_interests'
          AND r.record_type IN ('interest', 'travel')
          AND (r.external_id IS NULL OR r.external_id_type IS NULL)) AS rmfi_missing,
      (SELECT COUNT(*)::int FROM records r
        INNER JOIN sources s ON s.id = r.source_id
        WHERE s.source_type = 'appg_register'
          AND (r.external_id IS NULL OR r.external_id_type IS NULL)) AS appg_missing,
      (SELECT COUNT(*)::int FROM records r
        INNER JOIN sources s ON s.id = r.source_id
        WHERE s.source_type = 'electoral_commission'
          AND r.record_type = 'donation'
          AND (r.ec_ref IS NULL OR trim(r.ec_ref) = '')) AS ec_missing_ec_ref
  `);
  const covRow = (cov.rows?.[0] ?? {}) as Row;
  console.log(`   RMFI interest/travel missing external_id: ${n(covRow.rmfi_missing)}`);
  console.log(`   APPG records missing external_id:         ${n(covRow.appg_missing)}`);
  console.log(`   EC donations missing ec_ref:              ${n(covRow.ec_missing_ec_ref)}`);

  console.log("\n4) Ingestion errors table (total rows)");
  const errCount = await db.execute(sql`SELECT COUNT(*)::int AS n FROM ingestion_errors`);
  const errN = n((errCount.rows?.[0] as Row)?.n);
  console.log(`   ingestion_errors rows: ${errN}`);

  console.log("\n5) Events vs records (orphan events)");
  const evOrphan = await db.execute(sql`
    SELECT COUNT(*)::int AS n
    FROM events e
    LEFT JOIN records r ON r.id = e.record_id
    WHERE r.id IS NULL
  `);
  console.log(`   events with missing record_id: ${n((evOrphan.rows?.[0] as Row)?.n)}`);

  let failed = false;
  const reasons: string[] = [];

  if (report.summary.orphanRecordsCount > 0) {
    failed = true;
    reasons.push(`orphan_records=${report.summary.orphanRecordsCount}`);
  }
  if (report.summary.duplicateRecordGroupsCount > 0) {
    failed = true;
    reasons.push(`duplicate_record_groups=${report.summary.duplicateRecordGroupsCount}`);
  }
  if (extRows.length > 0) {
    failed = true;
    reasons.push(`external_id_duplicate_groups=${extRows.length}`);
  }
  if (n((evOrphan.rows?.[0] as Row)?.n) > 0) {
    failed = true;
    reasons.push(`orphan_events=${n((evOrphan.rows?.[0] as Row)?.n)}`);
  }

  if (strict) {
    if (report.summary.duplicatePeopleCount > 0) {
      failed = true;
      reasons.push(`duplicate_people_groups=${report.summary.duplicatePeopleCount}`);
    }
    if (report.summary.duplicateOrgsCount > 0) {
      failed = true;
      reasons.push(`duplicate_org_groups=${report.summary.duplicateOrgsCount}`);
    }
  }

  console.log("\n--- Result ---");
  if (failed) {
    console.log(`FAIL: ${reasons.join("; ")}`);
    console.log("Fix data or run dedupe/backfill scripts, then re-run.");
    if (strict) {
      console.log("(VALIDATE_STRICT=1: duplicate people/orgs also fail the run.)");
    }
  } else {
    console.log("PASS: no blocking integrity issues detected.");
    if (n(covRow.rmfi_missing) + n(covRow.appg_missing) + n(covRow.ec_missing_ec_ref) > 0) {
      console.log(
        "Note: some coverage gaps above — often OK before backfill; see docs/DATA-FLOW-ALL-IMPORTERS.md",
      );
    }
  }

  if (asJson) {
    const summary = {
      ok: !failed,
      reasons,
      verification: report.summary,
      externalIdDuplicateGroups: extRows.length,
      coverage: {
        rmfiMissingExternalId: n(covRow.rmfi_missing),
        appgMissingExternalId: n(covRow.appg_missing),
        ecMissingEcRef: n(covRow.ec_missing_ec_ref),
      },
      ingestionErrors: errN,
      strict,
    };
    console.log(JSON.stringify(summary));
  }

  await pool.end();
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
