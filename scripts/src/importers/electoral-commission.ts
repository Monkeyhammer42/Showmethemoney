import { createIngestionRun } from "@workspace/db/queries";
import { pool } from "../pipeline.js";
import { runElectoralCommissionIngest } from "@workspace/db/ingestion/electoralCommissionIngest";

async function main() {
  console.log("Electoral Commission Donations Importer");
  console.log("========================================");
  console.log(
    `DB target: ${process.env.DATABASE_URL ? "set" : "missing"}; timeout=${process.env.DB_CONNECTION_TIMEOUT_MS ?? "10000"}ms`,
  );

  console.log("Creating ingestion run...");
  const run = await createIngestionRun({});
  console.log(`Created ingestion run #${run.id}`);
  try {
    console.log("Starting Electoral Commission ingestion...");
    await runElectoralCommissionIngest(run.id);
    console.log("Done.");
  } catch (e) {
    console.error("Import failed:", e instanceof Error ? e.message : e);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
