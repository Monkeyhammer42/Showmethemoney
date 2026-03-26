import { Router, type IRouter } from "express";
import {
  getReviewQueueRecords,
  updateRecordReviewStatus,
  bulkApproveRecords,
  getAdminRecordFull,
  adminUpdateRecord,
  adminCreateRecord,
  deleteRecordById,
  searchAdminRecords,
  listSourcesBrief,
  type AdminRecordCreateInput,
  type AdminRecordUpdateInput,
} from "@workspace/db/queries";

const router: IRouter = Router();

const ALLOWED_STATUSES = ["human_checked", "disputed", "corrected"] as const;

router.get("/admin/records/search", async (req, res) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q : "";
    const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10) || 20));
    const result = await searchAdminRecords({ q, page, limit });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/admin/sources/brief", async (_req, res) => {
  try {
    const sources = await listSourcesBrief();
    res.json({ sources });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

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

router.post("/admin/records", async (req, res) => {
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const sourceId = Number(body.sourceId);
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const recordType = typeof body.recordType === "string" ? body.recordType.trim() : "";
    if (!Number.isFinite(sourceId) || sourceId <= 0 || !title || !recordType) {
      res.status(400).json({ error: "sourceId (positive integer), title, and recordType are required" });
      return;
    }
    const input: AdminRecordCreateInput = {
      sourceId,
      title,
      recordType: recordType as AdminRecordCreateInput["recordType"],
      summary: body.summary === null ? null : typeof body.summary === "string" ? body.summary : undefined,
      date: body.date === null ? null : typeof body.date === "string" ? body.date : undefined,
      amount: body.amount === null ? null : typeof body.amount === "string" ? body.amount : undefined,
      reviewNote: body.reviewNote === null ? null : typeof body.reviewNote === "string" ? body.reviewNote : undefined,
      ecRef: body.ecRef === null ? null : typeof body.ecRef === "string" ? body.ecRef : undefined,
      adminFlagged: typeof body.adminFlagged === "boolean" ? body.adminFlagged : undefined,
      personId: body.personId === null ? null : typeof body.personId === "number" ? body.personId : undefined,
      organisationId: body.organisationId === null ? null : typeof body.organisationId === "number" ? body.organisationId : undefined,
      appgId: body.appgId === null ? null : typeof body.appgId === "number" ? body.appgId : undefined,
      donationDetail: body.donationDetail as AdminRecordCreateInput["donationDetail"],
      interestDetail: body.interestDetail as AdminRecordCreateInput["interestDetail"],
      travelDetail: body.travelDetail as AdminRecordCreateInput["travelDetail"],
      appgOfficerDetail: body.appgOfficerDetail as AdminRecordCreateInput["appgOfficerDetail"],
      appgSupportDetail: body.appgSupportDetail as AdminRecordCreateInput["appgSupportDetail"],
    };
    if (typeof body.reviewStatus === "string" && body.reviewStatus.trim()) {
      input.reviewStatus = body.reviewStatus as AdminRecordCreateInput["reviewStatus"];
    }
    const created = await adminCreateRecord(input);
    if (!created) {
      res.status(400).json({ error: "Invalid sourceId or insert failed" });
      return;
    }
    res.status(201).json({ ok: true, id: created.id });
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

router.get("/admin/records/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id) || id <= 0) {
      res.status(400).json({ error: "Invalid record ID" });
      return;
    }
    const record = await getAdminRecordFull(id);
    if (!record) {
      res.status(404).json({ error: "Record not found" });
      return;
    }
    res.json(record);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.patch("/admin/records/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id) || id <= 0) {
      res.status(400).json({ error: "Invalid record ID" });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const patch: AdminRecordUpdateInput = {};
    if (typeof body.title === "string") patch.title = body.title;
    if (body.summary !== undefined) patch.summary = body.summary === null ? null : String(body.summary);
    if (typeof body.recordType === "string" && body.recordType.trim()) patch.recordType = body.recordType as AdminRecordUpdateInput["recordType"];
    if (body.date !== undefined) patch.date = body.date === null ? null : String(body.date);
    if (body.amount !== undefined) patch.amount = body.amount === null ? null : String(body.amount);
    if (typeof body.reviewStatus === "string" && body.reviewStatus.trim()) {
      patch.reviewStatus = body.reviewStatus as AdminRecordUpdateInput["reviewStatus"];
    }
    if (body.reviewNote !== undefined) patch.reviewNote = body.reviewNote === null ? null : String(body.reviewNote);
    if (body.disclosureNote !== undefined) patch.disclosureNote = body.disclosureNote === null ? null : String(body.disclosureNote);
    if (typeof body.directness === "string") patch.directness = body.directness as AdminRecordUpdateInput["directness"];
    if (typeof body.confidenceBand === "string") patch.confidenceBand = body.confidenceBand as AdminRecordUpdateInput["confidenceBand"];
    if (body.ecRef !== undefined) patch.ecRef = body.ecRef === null ? null : String(body.ecRef);
    if (typeof body.adminFlagged === "boolean") patch.adminFlagged = body.adminFlagged;
    if (body.personId !== undefined) patch.personId = body.personId === null ? null : Number(body.personId);
    if (body.organisationId !== undefined) patch.organisationId = body.organisationId === null ? null : Number(body.organisationId);
    if (body.appgId !== undefined) patch.appgId = body.appgId === null ? null : Number(body.appgId);
    if (body.councilId !== undefined) patch.councilId = body.councilId === null ? null : Number(body.councilId);
    if (body.planningApplicationId !== undefined) {
      patch.planningApplicationId = body.planningApplicationId === null ? null : Number(body.planningApplicationId);
    }
    if (body.committeeId !== undefined) patch.committeeId = body.committeeId === null ? null : Number(body.committeeId);
    if (body.donationDetail && typeof body.donationDetail === "object") patch.donationDetail = body.donationDetail as AdminRecordUpdateInput["donationDetail"];
    if (body.interestDetail && typeof body.interestDetail === "object") patch.interestDetail = body.interestDetail as AdminRecordUpdateInput["interestDetail"];
    if (body.travelDetail && typeof body.travelDetail === "object") patch.travelDetail = body.travelDetail as AdminRecordUpdateInput["travelDetail"];
    if (body.appgOfficerDetail && typeof body.appgOfficerDetail === "object") {
      patch.appgOfficerDetail = body.appgOfficerDetail as AdminRecordUpdateInput["appgOfficerDetail"];
    }
    if (body.appgSupportDetail && typeof body.appgSupportDetail === "object") {
      patch.appgSupportDetail = body.appgSupportDetail as AdminRecordUpdateInput["appgSupportDetail"];
    }

    const ok = await adminUpdateRecord(id, patch);
    if (!ok) {
      res.status(404).json({ error: "Record not found" });
      return;
    }
    const updated = await getAdminRecordFull(id);
    res.json({ ok: true, record: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.delete("/admin/records/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id) || id <= 0) {
      res.status(400).json({ error: "Invalid record ID" });
      return;
    }
    const result = await deleteRecordById(id);
    if (!result.ok) {
      if (result.error === "Record not found") {
        res.status(404).json({ error: result.error });
        return;
      }
      if (result.error?.includes("Approved")) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.status(500).json({ error: result.error ?? "Delete failed" });
      return;
    }
    res.json({ ok: true, deletedId: id });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

export default router;
