import { Router, type IRouter } from "express";
import {
  getWatchlistEntries,
  getWatchlistEntry,
  getIngestionRuns,
  getIngestionRunDetail,
  createIngestionRun,
  updateIngestionRunStatus,
} from "@workspace/db/queries";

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
    const { watchlistId } = req.body as { watchlistId?: number };
    if (!watchlistId || typeof watchlistId !== "number" || watchlistId <= 0) {
      res.status(400).json({ error: "watchlistId is required and must be a positive number" });
      return;
    }

    const entry = await getWatchlistEntry(watchlistId);
    if (!entry) {
      res.status(404).json({ error: "Watchlist entry not found" });
      return;
    }

    const run = await createIngestionRun({ watchlistId });

    res.status(201).json({
      runId: run.id,
      watchlistId,
      status: "pending",
      message: "Ingestion run created. Importer should be triggered separately.",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

export default router;
