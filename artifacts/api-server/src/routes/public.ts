/**
 * Public API for researchers and external tools.
 * Read-only endpoints. No auth required.
 */
import { Router, type IRouter } from "express";
import {
  listCouncils,
  getRecordsIndex,
  getCouncilDetailForApi,
} from "@workspace/db/queries";

const router: IRouter = Router();

router.get("/public/councils", async (req, res) => {
  try {
    const q = req.query.q != null ? String(req.query.q) : undefined;
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? 50), 10) || 50));
    const rows = await listCouncils({ q, limit });
    res.json({ councils: rows });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/public/councils/:slug", async (req, res) => {
  try {
    const slug = req.params.slug;
    if (!slug) {
      res.status(400).json({ error: "Slug required" });
      return;
    }
    const data = await getCouncilDetailForApi(slug);
    if (!data) {
      res.status(404).json({ error: "Council not found" });
      return;
    }
    res.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/public/records", async (req, res) => {
  try {
    const page = Math.max(1, parseInt(String(req.query.page ?? 1), 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? 20), 10) || 20));
    const recordType = req.query.recordType ? String(req.query.recordType) : undefined;
    const result = await getRecordsIndex({
      page,
      limit,
      recordType,
      reviewStatus: "human_checked",
    });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

export default router;
