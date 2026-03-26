import { spawn } from "node:child_process";
import { Router, type IRouter } from "express";
import {
  getWatchlistEntries,
  getWatchlistEntry,
  createWatchlistEntry,
  updateWatchlistEntry,
  deleteWatchlistEntry,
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

router.post("/admin/ingest/watchlist", async (req, res) => {
  try {
    const body = req.body as {
      name?: string;
      url?: string;
      sourceType?: string;
      checkFrequency?: string;
    };

    if (!body?.name || !body?.url || !body?.sourceType) {
      res.status(400).json({ error: "name, url, and sourceType are required" });
      return;
    }

    const created = await createWatchlistEntry({
      name: body.name,
      url: body.url,
      sourceType: body.sourceType as never,
      checkFrequency: body.checkFrequency as never,
      isActive: true,
    });

    res.status(201).json({ entry: created });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.patch("/admin/ingest/watchlist/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id) || id <= 0) {
      res.status(400).json({ error: "Invalid watchlist ID" });
      return;
    }

    const body = req.body as {
      name?: string;
      url?: string;
      sourceType?: string;
      checkFrequency?: string;
      isActive?: boolean;
    };

    const updated = await updateWatchlistEntry(id, {
      name: body.name,
      url: body.url,
      sourceType: body.sourceType as never,
      checkFrequency: body.checkFrequency as never,
      isActive: body.isActive,
    });

    if (!updated) {
      res.status(404).json({ error: "Watchlist entry not found" });
      return;
    }

    res.json({ entry: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.delete("/admin/ingest/watchlist/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id) || id <= 0) {
      res.status(400).json({ error: "Invalid watchlist ID" });
      return;
    }

    const deleted = await deleteWatchlistEntry(id);
    if (!deleted) {
      res.status(404).json({ error: "Watchlist entry not found" });
      return;
    }

    res.json({ entry: deleted });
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

/** Failed ingestion rows with raw source payloads (JSON array or JSONL download). */
router.get("/admin/ingest/runs/:id/failed-rows", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id) || id <= 0) {
      res.status(400).json({ error: "Invalid run ID" });
      return;
    }
    const run = await getIngestionRunDetail(id);
    if (!run) {
      res.status(404).json({ error: "Ingestion run not found" });
      return;
    }
    const failed = run.items.filter((i) => i.status === "failed");
    const format = typeof req.query.format === "string" ? req.query.format : "json";
    if (format === "jsonl") {
      res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="ingestion-run-${id}-failed.jsonl"`);
      for (const row of failed) {
        const line = JSON.stringify({
          rowIndex: row.rowIndex,
          rawRowId: row.rawRowId,
          errorMessage: row.errorMessage,
          rawData: row.rawData,
          recordId: row.recordId,
        });
        res.write(line + "\n");
      }
      res.end();
      return;
    }
    res.json({ runId: id, failed });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.post("/admin/ingest/local-members", async (req, res) => {
  try {
    const body = (req.body ?? {}) as {
      csvUrl?: string;
      enableFallback?: boolean;
      fallbackCouncilName?: string;
      cleanupBeforeImport?: boolean;
    };

    const csvUrl = body.csvUrl?.trim() || "";
    const enableFallback = body.enableFallback === true;
    const fallbackCouncilName = body.fallbackCouncilName?.trim() || "";
    const cleanupBeforeImport = body.cleanupBeforeImport === true;

    const env = { ...process.env };
    if (csvUrl) env.LOCAL_MEMBERS_CSV_URL = csvUrl;
    env.LOCAL_ALLOW_DEFAULT_COUNCIL = enableFallback ? "1" : "0";
    if (enableFallback && fallbackCouncilName) {
      env.LOCAL_DEFAULT_COUNCIL_NAME = fallbackCouncilName;
    } else {
      delete env.LOCAL_DEFAULT_COUNCIL_NAME;
    }
    env.LOCAL_MEMBERS_CLEANUP = cleanupBeforeImport ? "1" : "0";

    const child = spawn("pnpm", ["--filter", "@workspace/scripts", "run", "import:local-members"], {
      stdio: "inherit",
      env,
      shell: process.platform === "win32",
    });

    child.on("error", (err) => {
      console.error("[admin-ingest] local-members launch failed:", err);
    });

    res.status(202).json({
      status: "started",
      pid: child.pid ?? null,
      message:
        "Local members import launched. Refresh ingestion history in ~10-30 seconds. Fallback is applied only when explicitly enabled.",
      options: {
        csvUrl: csvUrl || null,
        enableFallback,
        fallbackCouncilName: enableFallback ? fallbackCouncilName || null : null,
        cleanupBeforeImport,
      },
    });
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
