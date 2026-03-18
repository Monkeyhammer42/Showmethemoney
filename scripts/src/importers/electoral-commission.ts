import { createIngestionRun } from "@workspace/db/queries";
import { pool } from "../pipeline.js";
import { runElectoralCommissionIngest } from "@workspace/db/ingestion/electoralCommissionIngest";

async function main() {
  console.log("Electoral Commission Donations Importer");
  console.log("========================================");

  const run = await createIngestionRun({});
  try {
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
