import { Router, type IRouter } from "express";
import { getGraphPath, getSharedIntermediaries, getEgoGraph } from "@workspace/db/queries";

const router: IRouter = Router();

function parseEntityRef(ref: unknown): { entityType: "person" | "organisation" | "appg"; entityId: number } | null {
  const raw = Array.isArray(ref) ? ref[0] : ref;
  if (!raw) return null;
  const s = String(raw);
  // Accept `person:123` or `organisation:123`
  const [tRaw, idRaw] = s.split(":");
  const t = (tRaw ?? "").toLowerCase();
  const id = parseInt(String(idRaw ?? ""), 10);
  if (!Number.isFinite(id)) return null;
  if (t === "person") return { entityType: "person", entityId: id };
  if (t === "organisation" || t === "organization") return { entityType: "organisation", entityId: id };
  if (t === "appg") return { entityType: "appg", entityId: id };
  return null;
}

router.get("/graph/ego", async (req, res) => {
  try {
    const parsed = parseEntityRef(req.query.entity);
    if (!parsed) {
      res.status(400).json({ error: "entity must be provided as e.g. person:1" });
      return;
    }
    const depth = (() => {
      const v = Array.isArray(req.query.depth) ? req.query.depth[0] : req.query.depth;
      const n = v == null ? NaN : parseInt(String(v), 10);
      return Number.isFinite(n) ? Math.max(1, Math.min(8, n)) : 2;
    })();
    const limit = (() => {
      const v = Array.isArray(req.query.limit) ? req.query.limit[0] : req.query.limit;
      const n = v == null ? NaN : parseInt(String(v), 10);
      return Number.isFinite(n) ? Math.max(50, Math.min(2000, n)) : 500;
    })();
    const dateFrom = req.query.dateFrom ? String(req.query.dateFrom) : undefined;
    const dateTo = req.query.dateTo ? String(req.query.dateTo) : undefined;
    const result = await getEgoGraph({
      entityType: parsed.entityType,
      entityId: parsed.entityId,
      depth,
      limit,
      dateFrom,
      dateTo,
    });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/graph/path", async (req, res) => {
  try {
    const fromParsed = parseEntityRef(req.query.from);
    const toParsed = parseEntityRef(req.query.to);
    if (!fromParsed || !toParsed) {
      res.status(400).json({ error: "from and to must be provided as e.g. person:1" });
      return;
    }
    const maxDepth = (() => {
      const v = Array.isArray(req.query.maxDepth) ? req.query.maxDepth[0] : req.query.maxDepth;
      const n = v == null ? NaN : parseInt(String(v), 10);
      return Number.isFinite(n) ? Math.max(1, Math.min(10, n)) : 5;
    })();
    const dateFrom = req.query.dateFrom ? String(req.query.dateFrom) : undefined;
    const dateTo = req.query.dateTo ? String(req.query.dateTo) : undefined;

    const result = await getGraphPath({
      fromType: fromParsed.entityType,
      fromId: fromParsed.entityId,
      toType: toParsed.entityType,
      toId: toParsed.entityId,
      maxDepth,
      dateFrom,
      dateTo,
    });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/analytics/shared-intermediaries", async (req, res) => {
  try {
    const fromParsed = parseEntityRef(req.query.from);
    const toParsed = parseEntityRef(req.query.to);
    if (!fromParsed || !toParsed) {
      res.status(400).json({ error: "from and to must be provided as e.g. person:1" });
      return;
    }
    const result = await getSharedIntermediaries({
      fromType: fromParsed.entityType,
      fromId: fromParsed.entityId,
      toType: toParsed.entityType,
      toId: toParsed.entityId,
    });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

export default router;

