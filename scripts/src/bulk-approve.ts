/**
 * CLI to publish "unreviewed" records as official-register data
 * (review_status = auto_ingested, shown as "From official register — not individually reviewed").
 * It never marks records as reviewed by a person.
 *
 * Usage:
 *   pnpm --filter @workspace/scripts run bulk-approve
 *   pnpm --filter @workspace/scripts run bulk-approve -- --source-type electoral_commission
 *   pnpm --filter @workspace/scripts run bulk-approve -- --limit 100000
 */
import { pool } from "@workspace/db";
import { bulkApproveRecords } from "@workspace/db/queries";

function parseArgs(): { sourceType?: string; recordType?: string; limit?: number } {
  const args = process.argv.slice(2);
  const opts: { sourceType?: string; recordType?: string; limit?: number } = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--source-type" && args[i + 1]) {
      opts.sourceType = args[++i];
    } else if (args[i] === "--record-type" && args[i + 1]) {
      opts.recordType = args[++i];
    } else if (args[i] === "--limit" && args[i + 1]) {
      const n = parseInt(args[++i], 10);
      if (Number.isFinite(n) && n > 0) opts.limit = n;
    }
  }
  return opts;
}

async function main() {
  try {
    console.log("Publish unreviewed records as official-register data");
    console.log("====================================================");
    console.log(`DB: ${process.env.DATABASE_URL ? "set" : "missing"}`);

    const opts = parseArgs();
    if (opts.sourceType) console.log(`Source type: ${opts.sourceType}`);
    if (opts.recordType) console.log(`Record type: ${opts.recordType}`);
    if (opts.limit) console.log(`Limit: ${opts.limit.toLocaleString()}`);
    if (!opts.sourceType && !opts.recordType && !opts.limit) {
      console.log("Publishing all unreviewed records (no filters).");
    }

    console.log("\nStarting...");
    const start = Date.now();
    const result = await bulkApproveRecords(opts);
    const elapsed = ((Date.now() - start) / 1000).toFixed(1);
    console.log(`Done. Published ${result.updated.toLocaleString()} records in ${elapsed}s.`);
  } catch (err) {
    console.error("Publish failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
