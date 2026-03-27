import { Router, type IRouter } from "express";
import {
  listCouncils,
  getCouncilDetailForApi,
  getCouncilPlanningApplications,
  getPlanningApplicationById,
  getCouncilBySlug,
  getCouncilById,
  listPlanningApplicationsAcrossCouncils,
} from "@workspace/db/queries";

const router: IRouter = Router();

function parseSlug(raw: string | undefined): string | null {
  if (!raw || typeof raw !== "string" || raw.length === 0 || raw.length > 200) return null;
  return raw;
}

function parseId(raw: string | undefined): number | null {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) return null;
  return n;
}

router.get("/local/planning", async (req, res) => {
  try {
    const councilSlug = req.query.council ? String(req.query.council) : undefined;
    const status = req.query.status ? String(req.query.status) : undefined;
    const limitRaw = req.query.limit != null ? Number(req.query.limit) : 50;
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(100, limitRaw) : 50;
    const applications = await listPlanningApplicationsAcrossCouncils({
      councilSlug,
      status,
      limit,
    });
    res.json({ applications });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(400).json({ error: message });
  }
});

router.get("/local/councils", async (req, res) => {
  try {
    const q = req.query.q != null ? String(req.query.q) : undefined;
    const limitRaw = req.query.limit != null ? Number(req.query.limit) : undefined;
    const limit =
      Number.isFinite(limitRaw) && limitRaw! > 0 ? Math.min(100, limitRaw!) : 50;
    const pageRaw = req.query.page != null ? Number(req.query.page) : 1;
    const page = Number.isFinite(pageRaw) && pageRaw > 0 ? Math.floor(pageRaw) : 1;
    const offset = (page - 1) * limit;
    const { councils, total } = await listCouncils({ q, limit, offset });
    res.json({ councils, total, page, limit });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(400).json({ error: message });
  }
});

router.get("/local/councils/:slug", async (req, res) => {
  try {
    const slug = parseSlug(req.params.slug);
    if (!slug) {
      res.status(400).json({ error: "Invalid slug" });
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
    res.status(400).json({ error: message });
  }
});

router.get("/local/councils/:slug/planning", async (req, res) => {
  try {
    const slug = parseSlug(req.params.slug);
    if (!slug) {
      res.status(400).json({ error: "Invalid slug" });
      return;
    }
    const council = await getCouncilBySlug(slug);
    if (!council) {
      res.status(404).json({ error: "Council not found" });
      return;
    }
    const limitRaw = req.query.limit != null ? Number(req.query.limit) : 50;
    const limit =
      Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(100, limitRaw) : 50;
    const applications = await getCouncilPlanningApplications(council.id, limit);
    res.json({ council: { slug: council.slug, name: council.name }, applications });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(400).json({ error: message });
  }
});

router.get("/local/planning/:id", async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (id == null) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const row = await getPlanningApplicationById(id);
    if (!row) {
      res.status(404).json({ error: "Planning application not found" });
      return;
    }
    const council = await getCouncilById(row.councilId);
    res.json({
      application: {
        id: row.id,
        reference: row.reference,
        title: row.title,
        addressText: row.addressText,
        applicantRaw: row.applicantRaw,
        status: row.status,
        decidedAt: row.decidedAt,
        sourceUrl: row.sourceUrl,
        organisationId: row.organisationId,
      },
      council: council
        ? { slug: council.slug, name: council.name }
        : null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(400).json({ error: message });
  }
});

export default router;
