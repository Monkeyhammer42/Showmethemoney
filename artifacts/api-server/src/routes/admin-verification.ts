import { Router, type IRouter } from "express";
import {
  runVerification,
  mergePeople,
  mergeOrganisations,
  deleteDuplicateRecords,
  deleteOrphanRecord,
  dismissDuplicateRecordPair,
  listDuplicatePairDismissals,
} from "@workspace/db/queries";

const router: IRouter = Router();

function parseNumber(v: unknown, fallback: number): number {
  const raw = Array.isArray(v) ? v[0] : v;
  const n = raw == null ? NaN : parseInt(String(raw), 10);
  return Number.isFinite(n) ? n : fallback;
}

router.get("/admin/verification", async (req, res) => {
  try {
    const result = await runVerification({
      limitPeople: parseNumber(req.query.limitPeople, 50),
      limitOrgs: parseNumber(req.query.limitOrgs, 50),
      limitRecordGroups: parseNumber(req.query.limitRecordGroups, 30),
      limitOrphans: parseNumber(req.query.limitOrphans, 100),
    });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.post("/admin/verification/merge-people", async (req, res) => {
  try {
    const { keepId, mergeId } = req.body as { keepId?: number; mergeId?: number };
    if (!Number.isFinite(keepId) || !Number.isFinite(mergeId)) {
      res.status(400).json({ error: "keepId and mergeId required" });
      return;
    }
    const result = await mergePeople(Number(keepId), Number(mergeId));
    if (!result.ok) {
      res.status(400).json({ error: result.error ?? "Merge failed" });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.post("/admin/verification/merge-organisations", async (req, res) => {
  try {
    const { keepId, mergeId } = req.body as { keepId?: number; mergeId?: number };
    if (!Number.isFinite(keepId) || !Number.isFinite(mergeId)) {
      res.status(400).json({ error: "keepId and mergeId required" });
      return;
    }
    const result = await mergeOrganisations(Number(keepId), Number(mergeId));
    if (!result.ok) {
      res.status(400).json({ error: result.error ?? "Merge failed" });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.post("/admin/verification/delete-duplicate-records", async (req, res) => {
  try {
    const { keepId, deleteIds } = req.body as { keepId?: number; deleteIds?: number[] };
    if (!Number.isFinite(keepId) || !Array.isArray(deleteIds)) {
      res.status(400).json({ error: "keepId and deleteIds required" });
      return;
    }
    const result = await deleteDuplicateRecords(Number(keepId), deleteIds.map(Number));
    if (!result.ok) {
      res.status(400).json({ error: result.error ?? "Delete failed" });
      return;
    }
    res.json({ ok: true, deleted: result.deleted });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/admin/verification/dismissed-duplicate-pairs", async (req, res) => {
  try {
    const page = Math.max(1, parseInt(String(req.query.page ?? 1), 10) || 1);
    const limit = Math.min(500, Math.max(1, parseInt(String(req.query.limit ?? 50), 10) || 50));
    const result = await listDuplicatePairDismissals({ page, limit });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.post("/admin/verification/dismiss-duplicate-pair", async (req, res) => {
  try {
    const { recordIdA, recordIdB, note } = req.body as {
      recordIdA?: number;
      recordIdB?: number;
      note?: string | null;
    };
    if (!Number.isFinite(recordIdA) || !Number.isFinite(recordIdB)) {
      res.status(400).json({ error: "recordIdA and recordIdB required" });
      return;
    }
    const result = await dismissDuplicateRecordPair(Number(recordIdA), Number(recordIdB), {
      note: note ?? null,
      createdBy: null,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error ?? "Failed" });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.post("/admin/verification/delete-orphan-record", async (req, res) => {
  try {
    const { recordId } = req.body as { recordId?: number };
    if (!Number.isFinite(recordId)) {
      res.status(400).json({ error: "recordId required" });
      return;
    }
    const result = await deleteOrphanRecord(Number(recordId));
    if (!result.ok) {
      res.status(400).json({ error: result.error ?? "Delete failed" });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

export default router;
