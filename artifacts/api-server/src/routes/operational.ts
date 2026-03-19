import { Router, type IRouter } from "express";
import { getWatchlistDrift, getSourceCoverage, getPossibleDuplicates, getRecordHistory } from "@workspace/db/queries";

const router: IRouter = Router();

function parseNumber(v: unknown, fallback: number) {
  const raw = Array.isArray(v) ? v[0] : v;
  const n = raw == null ? NaN : parseInt(String(raw), 10);
  return Number.isFinite(n) ? n : fallback;
}

router.get("/analytics/watchlist-drift", async (req, res) => {
  try {
    const limit = parseNumber(req.query.limit, 10);
    const result = await getWatchlistDrift({ limit });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/analytics/source-coverage", async (req, res) => {
  try {
    const result = await getSourceCoverage({ limitSources: 50 });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/analytics/possible-duplicates", async (req, res) => {
  try {
    const limit = parseNumber(req.query.limit, 15);
    const result = await getPossibleDuplicates({ limit });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/records/:id/history", async (req, res) => {
  try {
    const id = parseNumber(req.params.id, 0);
    if (!Number.isFinite(id) || id <= 0) {
      res.status(400).json({ error: "Invalid record id" });
      return;
    }
    const result = await getRecordHistory(id, { maxItems: 12 });
    if (!result) {
      res.status(404).json({ error: "Record not found" });
      return;
    }
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

export default router;

