import { Router, type IRouter } from "express";
import {
  runVerification,
  mergePeople,
  mergeOrganisations,
  deleteDuplicateRecords,
  deleteOrphanRecord,
  dismissDuplicateRecordPair,
  listDuplicatePairDismissals,
  listDuplicateSuggestions,
  rejectDuplicateSuggestion,
  listChMatchesForReview,
  reviewChMatch,
  listOrganisationCombines,
} from "@workspace/db/queries";
import { undoOrganisationCombine, runOrganisationCombines } from "@workspace/db/ingestion/combineOrganisations";
import { undoPersonCombine } from "@workspace/db/ingestion/combinePeople";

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

/** Possible duplicates flagged by importers (never auto-merged). */
router.get("/admin/verification/duplicate-suggestions", async (req, res) => {
  try {
    const t = String(req.query.entityType ?? "");
    const result = await listDuplicateSuggestions({
      entityType: t === "person" || t === "organisation" ? t : undefined,
      limit: parseNumber(req.query.limit, 50),
      offset: parseNumber(req.query.offset, 0),
    });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

/** Companies House officer ↔ person matches made on name only (need human review). */
router.get("/admin/verification/ch-matches", async (req, res) => {
  try {
    res.json({ items: await listChMatchesForReview(parseNumber(req.query.limit, 50)) });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.post("/admin/verification/ch-matches/:id/:decision", async (req, res) => {
  try {
    const id = parseNumber(req.params.id, NaN);
    const decision = req.params.decision;
    if (!Number.isFinite(id) || (decision !== "confirm" && decision !== "reject")) {
      res.status(400).json({ error: "Use /ch-matches/:id/confirm or /ch-matches/:id/reject" });
      return;
    }
    const ok = await reviewChMatch(id, decision);
    if (!ok) {
      res.status(404).json({ error: "Match not found" });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

/** Admin confirms the pair are different entities. */
/** Combined organisation pages, A to Z by the kept page. */
router.get("/admin/verification/organisation-combines", async (req, res) => {
  try {
    const basis = typeof req.query.basis === "string" && ["companies_house", "same_name"].includes(req.query.basis) ? req.query.basis : undefined;
    res.json(
      await listOrganisationCombines({
        basis,
        q: typeof req.query.q === "string" ? req.query.q : undefined,
        limit: parseNumber(req.query.limit, 50),
        offset: parseNumber(req.query.offset, 0),
      }),
    );
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Unknown error" });
  }
});

/** "These are different": undo one combine exactly and never combine the pair again. */
router.post("/admin/verification/organisation-combines/:id/undo", async (req, res) => {
  try {
    const id = parseNumber(req.params.id, NaN);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const note = typeof req.body?.note === "string" ? req.body.note.slice(0, 500) : undefined;
    res.json({ ok: true, ...(await undoOrganisationCombine(id, "admin", note)) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Unknown error" });
  }
});

/** "These are different": undo one person combine made by the duplicate checker; the checker keeps them apart from then on. */
router.post("/admin/verification/person-combines/:id/undo", async (req, res) => {
  try {
    const id = parseNumber(req.params.id, NaN);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    res.json({ ok: true, ...(await undoPersonCombine(id, "admin")) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Unknown error" });
  }
});

/** Run the combine now (same as the weekly step), in the background: it can take minutes. */
let combineJob: { running: boolean; startedAt: string | null; finishedAt: string | null; result: unknown; error: string | null; lines: string[] } = {
  running: false,
  startedAt: null,
  finishedAt: null,
  result: null,
  error: null,
  lines: [],
};
router.post("/admin/verification/organisation-combines/run", (req, res) => {
  if (combineJob.running) {
    res.status(409).json({ ...combineJob, error: "Already running" });
    return;
  }
  const dryRun = String(req.query.dryRun ?? "") === "1";
  combineJob = { running: true, startedAt: new Date().toISOString(), finishedAt: null, result: null, error: null, lines: [] };
  runOrganisationCombines({ dryRun, log: (l) => combineJob.lines.length < 200 && combineJob.lines.push(l) })
    .then(({ plans, summary }) => (combineJob.result = { dryRun, summary, count: plans.length }))
    .catch((e) => (combineJob.error = e instanceof Error ? e.message : String(e)))
    .finally(() => {
      combineJob.running = false;
      combineJob.finishedAt = new Date().toISOString();
    });
  res.status(202).json(combineJob);
});
router.get("/admin/verification/organisation-combines/run", (_req, res) => {
  res.json(combineJob);
});

router.post("/admin/verification/duplicate-suggestions/:id/reject", async (req, res) => {
  try {
    const id = parseNumber(req.params.id, NaN);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const result = await rejectDuplicateSuggestion(id);
    if (!result.ok) {
      res.status(404).json({ error: "Suggestion not found" });
      return;
    }
    res.json({ ok: true });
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
