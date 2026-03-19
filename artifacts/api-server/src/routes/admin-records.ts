import { Router, type IRouter } from "express";
import { getReviewQueueRecords, updateRecordReviewStatus, bulkApproveRecords } from "@workspace/db/queries";

const router: IRouter = Router();

const ALLOWED_STATUSES = ["human_checked", "disputed", "corrected"] as const;

router.get("/admin/records/review-queue", async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10) || 20));
    const result = await getReviewQueueRecords({ page, limit });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.post("/admin/records/bulk-approve", async (req, res) => {
  try {
    const body = (req.body || {}) as {
      sourceId?: number;
      sourceType?: string;
      recordType?: string;
      limit?: number;
    };
    const opts: Parameters<typeof bulkApproveRecords>[0] = {};
    if (body.sourceId != null) {
      const n = Number(body.sourceId);
      if (!Number.isFinite(n) || n <= 0) {
        res.status(400).json({ error: "sourceId must be a positive integer" });
        return;
      }
      opts.sourceId = n;
    }
    if (body.sourceType != null && typeof body.sourceType === "string" && body.sourceType.trim()) {
      opts.sourceType = body.sourceType.trim();
    }
    if (body.recordType != null && typeof body.recordType === "string" && body.recordType.trim()) {
      opts.recordType = body.recordType.trim();
    }
    if (body.limit != null) {
      const n = Number(body.limit);
      if (!Number.isFinite(n) || n < 0) {
        res.status(400).json({ error: "limit must be a non-negative integer" });
        return;
      }
      opts.limit = n;
    }
    const result = await bulkApproveRecords(opts);
    res.json({ ok: true, updated: result.updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.patch("/admin/records/:id/review-status", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id) || id <= 0) {
      res.status(400).json({ error: "Invalid record ID" });
      return;
    }
    const body = req.body as { status?: string; note?: string | null };
    const status = body.status;
    if (!status || typeof status !== "string" || !ALLOWED_STATUSES.includes(status as (typeof ALLOWED_STATUSES)[number])) {
      res.status(400).json({ error: "status must be one of: human_checked, disputed, corrected" });
      return;
    }
    if (status === "disputed" && (body.note === undefined || body.note === null || String(body.note).trim() === "")) {
      res.status(400).json({ error: "note is required when status is disputed" });
      return;
    }
    const updated = await updateRecordReviewStatus(id, {
      status: status as "human_checked" | "disputed" | "corrected",
      note: body.note !== undefined ? (body.note === null ? null : String(body.note)) : undefined,
    });
    if (!updated) {
      res.status(404).json({ error: "Record not found or status not updated" });
      return;
    }
    res.json({ ok: true, recordId: id, status });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

export default router;
