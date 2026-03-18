import { Router, type IRouter } from "express";
import {
  getWatchlistEntries,
  getWatchlistEntry,
  getIngestionRuns,
  getIngestionRunDetail,
  createIngestionRun,
} from "@workspace/db/queries";
import { executeIngestionRun } from "@workspace/db/ingestion/executor";

const router: IRouter = Router();

router.get("/admin/ingest/watchlist", async (_req, res) => {
  try {
    const entries = await getWatchlistEntries();
    res.json({ entries });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/admin/ingest/runs", async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10) || 20));
    const result = await getIngestionRuns({ page, limit });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/admin/ingest/runs/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id) || id <= 0) {
      res.status(400).json({ error: "Invalid run ID" });
      return;
    }
    const detail = await getIngestionRunDetail(id);
    if (!detail) {
      res.status(404).json({ error: "Ingestion run not found" });
      return;
    }
    res.json(detail);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.post("/admin/ingest/trigger", async (req, res) => {
  try {
    const { sourceWatchlistId } = req.body as { sourceWatchlistId?: number };
    if (!sourceWatchlistId || typeof sourceWatchlistId !== "number" || sourceWatchlistId <= 0) {
      res.status(400).json({ error: "sourceWatchlistId is required and must be a positive number" });
      return;
    }

    const entry = await getWatchlistEntry(sourceWatchlistId);
    if (!entry) {
      res.status(404).json({ error: "Watchlist entry not found" });
      return;
    }

    const run = await createIngestionRun({ watchlistId: sourceWatchlistId });

    setImmediate(() => {
      void executeIngestionRun(run.id).catch((err) => {
        console.error("[ingestion] background run failed:", err);
      });
    });

    res.status(202).json({
      runId: run.id,
      sourceWatchlistId,
      status: "running",
      message:
        "Ingestion started in the API process. Refresh ingestion history to see progress; Electoral Commission runs may take a minute.",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

export default router;
