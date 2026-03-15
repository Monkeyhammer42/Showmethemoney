import { createHash } from "crypto";
import { pool } from "../pipeline.js";
import {
  getWatchlistEntries,
  updateWatchlistLastChecked,
  createIngestionRun,
  updateIngestionRunStatus,
} from "@workspace/db/queries";

async function main() {
  console.log("Source Watchlist Scout");
  console.log("=====================");

  const entries = await getWatchlistEntries();

  if (entries.length === 0) {
    console.log("No watchlist entries found. Nothing to scout.");
    await pool.end();
    return;
  }

  console.log(`Found ${entries.length} watchlist entries to check.\n`);

  let changesDetected = 0;
  let unchanged = 0;
  let errors = 0;

  for (const entry of entries) {
    if (!entry.isActive) {
      console.log(`[SKIP] ${entry.name} — inactive`);
      continue;
    }

    console.log(`[CHECK] ${entry.name}`);
    console.log(`  URL: ${entry.url}`);

    try {
      const headers: Record<string, string> = {
        "User-Agent":
          "UK-Political-Influence-Tracker/1.0 (civic transparency research)",
      };

      const response = await fetch(entry.url, { headers });

      if (!response.ok) {
        console.log(
          `  [ERROR] HTTP ${response.status}: ${response.statusText}`,
        );
        errors++;
        continue;
      }

      const body = await response.text();
      const contentHash = createHash("sha256").update(body).digest("hex");

      const etag = response.headers.get("etag");
      const lastModified = response.headers.get("last-modified");
      const effectiveHash = etag || contentHash;

      console.log(`  Content hash: ${contentHash.substring(0, 16)}...`);
      if (etag) console.log(`  ETag: ${etag}`);
      if (lastModified) console.log(`  Last-Modified: ${lastModified}`);

      if (entry.lastContentHash === effectiveHash) {
        console.log(`  [UNCHANGED] No new data detected.`);
        unchanged++;
      } else {
        console.log(
          `  [CHANGED] New data detected! Previous hash: ${entry.lastContentHash?.substring(0, 16) || "(none)"}...`,
        );
        changesDetected++;

        const run = await createIngestionRun({ watchlistId: entry.id });
        await updateIngestionRunStatus(run.id, {
          status: "pending",
          startedAt: new Date(),
        });

        console.log(
          `  Created ingestion run #${run.id} — run the appropriate importer to process.`,
        );

        let importerCmd = "";
        switch (entry.sourceType) {
          case "electoral_commission":
            importerCmd = "pnpm --filter @workspace/scripts run import:ec";
            break;
          case "register_of_interests":
            importerCmd = "pnpm --filter @workspace/scripts run import:rmfi";
            break;
          case "appg_register":
            importerCmd = "pnpm --filter @workspace/scripts run import:appg";
            break;
          default:
            importerCmd = `(no importer for source type: ${entry.sourceType})`;
        }
        console.log(`  Suggested command: ${importerCmd}`);

        await updateWatchlistLastChecked(entry.id, effectiveHash);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`  [ERROR] ${msg}`);
      errors++;
    }

    console.log();
  }

  console.log("Scout Summary");
  console.log("=============");
  console.log(`  Changes detected: ${changesDetected}`);
  console.log(`  Unchanged: ${unchanged}`);
  console.log(`  Errors: ${errors}`);

  await pool.end();
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
