import { createHash } from "crypto";
import { execSync } from "child_process";
import { pool } from "./pipeline.js";
import {
  getWatchlistEntries,
  updateWatchlistLastChecked,
  createIngestionRun,
  updateIngestionRunStatus,
} from "@workspace/db/queries";

const IMPORTER_MAP: Record<string, string> = {
  electoral_commission: "import:ec",
  register_of_interests: "import:rmfi",
  appg_register: "import:appg",
};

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
          "Mozilla/5.0 (compatible; UK-Political-Influence-Tracker/1.0; civic transparency research)",
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      };

      if (entry.lastContentHash) {
        headers["If-None-Match"] = entry.lastContentHash;
      }
      if (entry.lastCheckedAt) {
        headers["If-Modified-Since"] = new Date(entry.lastCheckedAt).toUTCString();
      }

      const response = await fetch(entry.url, { headers });

      if (response.status === 304) {
        console.log(`  [UNCHANGED] 304 Not Modified`);
        unchanged++;
        await updateWatchlistLastChecked(entry.id, entry.lastContentHash!);
        continue;
      }

      if (!response.ok) {
        console.log(
          `  [ERROR] HTTP ${response.status}: ${response.statusText}`,
        );
        errors++;
        await updateWatchlistLastChecked(entry.id, entry.lastContentHash || "error");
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
        await updateWatchlistLastChecked(entry.id, effectiveHash);
      } else {
        console.log(
          `  [CHANGED] New data detected! Previous hash: ${entry.lastContentHash?.substring(0, 16) || "(none)"}...`,
        );
        changesDetected++;

        await updateWatchlistLastChecked(entry.id, effectiveHash);

        const run = await createIngestionRun({ watchlistId: entry.id });
        await updateIngestionRunStatus(run.id, {
          status: "running",
          startedAt: new Date(),
        });
        console.log(`  Created ingestion run #${run.id}`);

        const importerScript = IMPORTER_MAP[entry.sourceType];
        if (importerScript) {
          console.log(`  Running importer: pnpm --filter @workspace/scripts run ${importerScript}`);
          try {
            const output = execSync(
              `pnpm --filter @workspace/scripts run ${importerScript}`,
              {
                cwd: process.cwd(),
                timeout: 120_000,
                encoding: "utf-8",
                stdio: ["pipe", "pipe", "pipe"],
                env: { ...process.env },
              },
            );

            let recordsCreated = 0;
            const doneMatch = output.match(/Created:\s*(\d+)/);
            if (doneMatch) recordsCreated = parseInt(doneMatch[1], 10);

            await updateIngestionRunStatus(run.id, {
              status: "completed",
              completedAt: new Date(),
              recordsCreated,
            });

            console.log(`  Importer completed successfully.`);
            const lines = output.split("\n").filter((l) => l.includes("Done!"));
            if (lines.length > 0) console.log(`  ${lines[0].trim()}`);
          } catch (importErr) {
            const msg = importErr instanceof Error ? importErr.message : String(importErr);
            await updateIngestionRunStatus(run.id, {
              status: "failed",
              completedAt: new Date(),
              errorMessage: msg.substring(0, 500),
            });
            console.error(`  Importer failed: ${msg.substring(0, 200)}`);
          }
        } else {
          await updateIngestionRunStatus(run.id, {
            status: "failed",
            completedAt: new Date(),
            errorMessage: `No importer configured for source type: ${entry.sourceType}`,
          });
          console.log(
            `  No importer configured for source type: ${entry.sourceType}`,
          );
        }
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
