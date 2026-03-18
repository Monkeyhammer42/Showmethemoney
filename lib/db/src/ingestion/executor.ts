/**
 * Dispatches ingestion by watchlist source_type. Safe to call from API (background job).
 */
import { db } from "../index.js";
import { ingestionRuns } from "../schema/ingestion.js";
import { eq } from "drizzle-orm";
import { getWatchlistEntry, updateIngestionRunStatus } from "../queries/ingestion.js";
import { runElectoralCommissionIngest } from "./electoralCommissionIngest.js";

export async function executeIngestionRun(runId: number): Promise<void> {
  const rows = await db
    .select({
      watchlistId: ingestionRuns.watchlistId,
      status: ingestionRuns.status,
    })
    .from(ingestionRuns)
    .where(eq(ingestionRuns.id, runId))
    .limit(1);

  if (rows.length === 0) {
    console.error(`[ingestion] Run ${runId} not found`);
    return;
  }

  const { watchlistId, status } = rows[0];

  if (!watchlistId) {
    await updateIngestionRunStatus(runId, {
      status: "failed",
      completedAt: new Date(),
      errorMessage: "Ingestion run has no watchlist entry. Use CLI import for ad-hoc runs.",
    });
    return;
  }

  if (status === "completed" || status === "failed") {
    console.warn(`[ingestion] Run ${runId} already finished (${status}), skipping`);
    return;
  }

  const entry = await getWatchlistEntry(watchlistId);
  if (!entry) {
    await updateIngestionRunStatus(runId, {
      status: "failed",
      completedAt: new Date(),
      errorMessage: `Watchlist entry ${watchlistId} not found`,
    });
    return;
  }

  try {
    switch (entry.sourceType) {
      case "electoral_commission":
        await runElectoralCommissionIngest(runId);
        break;
      case "register_of_interests":
      case "appg_register":
        await updateIngestionRunStatus(runId, {
          status: "failed",
          completedAt: new Date(),
          errorMessage:
            `${entry.sourceType} is not yet wired for in-process ingestion. Run the CLI importer locally (e.g. pnpm --filter @workspace/scripts import:rmfi) or add an adapter.`,
        });
        break;
      default:
        await updateIngestionRunStatus(runId, {
          status: "failed",
          completedAt: new Date(),
          errorMessage: `No in-process importer for source type: ${entry.sourceType}`,
        });
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[ingestion] Run ${runId} failed:`, msg);
  }
}
