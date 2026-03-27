/**
 * Public API for researchers and external tools.
 * Read-only endpoints. No auth required.
 */
import { Router, type IRouter } from "express";
import { publicIssueReportRateLimit } from "../middleware/publicRateLimit";
import { createIssueReport, type IssueReportSubjectType } from "@workspace/db/queries";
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
    const pageRaw = req.query.page != null ? Number(req.query.page) : 1;
    const page = Number.isFinite(pageRaw) && pageRaw > 0 ? Math.floor(pageRaw) : 1;
    const offset = (page - 1) * limit;
    const { councils, total } = await listCouncils({ q, limit, offset });
    res.json({ councils, total, page, limit });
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

const SUBJECT_TYPES: IssueReportSubjectType[] = [
  "record",
  "person",
  "organisation",
  "appg",
  "council",
  "other",
];

router.post("/public/issue-reports", publicIssueReportRateLimit, async (req, res) => {
  try {
    const body = req.body as {
      subjectType?: string;
      subjectId?: number | null;
      pageUrl?: string;
      message?: string;
      contactEmail?: string | null;
      website?: string | null;
    };
    if (body.website != null && String(body.website).trim() !== "") {
      res.status(400).json({ error: "Invalid submission" });
      return;
    }
    const subjectType = body.subjectType as IssueReportSubjectType | undefined;
    if (!subjectType || !SUBJECT_TYPES.includes(subjectType)) {
      res.status(400).json({ error: "subjectType is required" });
      return;
    }
    const pageUrl = typeof body.pageUrl === "string" ? body.pageUrl.trim() : "";
    if (!pageUrl || pageUrl.length > 2000) {
      res.status(400).json({ error: "pageUrl is required" });
      return;
    }
    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!message || message.length > 8000) {
      res.status(400).json({ error: "message is required (max 8000 characters)" });
      return;
    }
    let subjectId: number | null = null;
    if (body.subjectId != null) {
      const n = Number(body.subjectId);
      if (!Number.isFinite(n) || n <= 0) {
        res.status(400).json({ error: "subjectId must be a positive integer when provided" });
        return;
      }
      subjectId = n;
    }
    const contactEmail =
      body.contactEmail == null || body.contactEmail === ""
        ? null
        : String(body.contactEmail).trim().slice(0, 320);

    const { id } = await createIssueReport({
      subjectType,
      subjectId,
      pageUrl,
      message,
      contactEmail,
      website: body.website ?? null,
    });
    res.status(201).json({ ok: true, id });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

export default router;
