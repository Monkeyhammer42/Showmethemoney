/**
 * Public API for researchers and external tools.
 * Read-only endpoints. No auth required.
 */
import { Router, type IRouter } from "express";
import {
  listCouncils,
  getRecordsIndex,
  getCouncilDetailForApi,
  listPeople,
  listOrganisations,
  getPersonProfilePageData,
  getOrganisationProfilePageData,
  getGraphPath,
} from "@workspace/db/queries";

const router: IRouter = Router();

function parseEntityRef(ref: unknown): { entityType: "person" | "organisation" | "appg"; entityId: number } | null {
  const raw = Array.isArray(ref) ? ref[0] : ref;
  if (!raw) return null;
  const s = String(raw);
  const [tRaw, idRaw] = s.split(":");
  const t = (tRaw ?? "").toLowerCase();
  const id = parseInt(String(idRaw ?? ""), 10);
  if (!Number.isFinite(id)) return null;
  if (t === "person") return { entityType: "person", entityId: id };
  if (t === "organisation" || t === "organization") return { entityType: "organisation", entityId: id };
  if (t === "appg") return { entityType: "appg", entityId: id };
  return null;
}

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

router.get("/public/people", async (req, res) => {
  try {
    const q = req.query.q != null ? String(req.query.q) : undefined;
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? 50), 10) || 50));
    const rows = await listPeople({ q, limit });
    res.json({ people: rows });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/public/people/:slug", async (req, res) => {
  try {
    const slug = req.params.slug;
    if (!slug) {
      res.status(400).json({ error: "Slug required" });
      return;
    }
    const data = await getPersonProfilePageData(slug);
    if (!data) {
      res.status(404).json({ error: "Person not found" });
      return;
    }
    res.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/public/organisations", async (req, res) => {
  try {
    const q = req.query.q != null ? String(req.query.q) : undefined;
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? 50), 10) || 50));
    const rows = await listOrganisations({ q, limit });
    res.json({ organisations: rows });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/public/organisations/:slug", async (req, res) => {
  try {
    const slug = req.params.slug;
    if (!slug) {
      res.status(400).json({ error: "Slug required" });
      return;
    }
    const data = await getOrganisationProfilePageData(slug);
    if (!data) {
      res.status(404).json({ error: "Organisation not found" });
      return;
    }
    res.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/public/graph/path", async (req, res) => {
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

export default router;
