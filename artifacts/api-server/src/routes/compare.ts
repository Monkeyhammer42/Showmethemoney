import { Router, type IRouter } from "express";
import { getCompareEntities, getRecordsIndex } from "@workspace/db/queries";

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

function parseNumber(v: unknown, fallback: number) {
  const raw = Array.isArray(v) ? v[0] : v;
  const n = raw == null ? NaN : parseInt(String(raw), 10);
  return Number.isFinite(n) ? n : fallback;
}

router.get("/compare", async (req, res) => {
  try {
    const left = parseEntityRef(req.query.left);
    const right = parseEntityRef(req.query.right);
    if (!left || !right) {
      res.status(400).json({ error: "Provide left and right like person:1" });
      return;
    }

    const result = await getCompareEntities({
      leftType: left.entityType,
      leftId: left.entityId,
      rightType: right.entityType,
      rightId: right.entityId,
    });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/export/compare", async (req, res) => {
  try {
    const left = parseEntityRef(req.query.left);
    const right = parseEntityRef(req.query.right);
    if (!left || !right) {
      res.status(400).json({ error: "Provide left and right like person:1" });
      return;
    }

    const format = String(Array.isArray(req.query.format) ? req.query.format[0] : req.query.format ?? "json").toLowerCase();
    const result = await getCompareEntities({
      leftType: left.entityType,
      leftId: left.entityId,
      rightType: right.entityType,
      rightId: right.entityId,
    });

    if (format === "csv") {
      const headers = ["organisationId", "organisationName", "organisationSlug", "evidenceBand", "donationCount", "interestCount", "totalAmount"];
      const rows = result.sharedOrganisations.map((o) =>
        headers
          .map((h) => {
            const v = (o as any)[h];
            const s = v == null ? "" : String(v);
            return `"${s.replace(/"/g, '""')}"`;
          })
          .join(","),
      );
      const csv = [headers.join(","), ...rows].join("\n");
      res.json({ format: "csv", csv });
      return;
    }

    res.json({ format: "json", data: result });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

function parseNum(v: unknown): number | undefined {
  const raw = Array.isArray(v) ? v[0] : v;
  if (raw == null) return undefined;
  const n = parseFloat(String(raw));
  return Number.isFinite(n) ? n : undefined;
}

router.get("/query/execute", async (req, res) => {
  try {
    const recordTypeRaw = req.query.recordType ? String(req.query.recordType) : undefined;
    const reviewStatusRaw = req.query.reviewStatus ? String(req.query.reviewStatus) : undefined;
    const directnessRaw = req.query.directness ? String(req.query.directness) : undefined;
    const amountMin = parseNum(req.query.amountMin);
    const amountMax = parseNum(req.query.amountMax);
    const dateFrom = req.query.dateFrom ? String(req.query.dateFrom) : undefined;
    const dateTo = req.query.dateTo ? String(req.query.dateTo) : undefined;
    const sector = req.query.sector ? String(req.query.sector) : undefined;
    const page = parseNumber(req.query.page, 1);
    const limit = parseNumber(req.query.limit, 20);

    const result = await getRecordsIndex({
      recordType: recordTypeRaw,
      reviewStatus: reviewStatusRaw,
      directness: directnessRaw,
      amountMin,
      amountMax,
      dateFrom,
      dateTo,
      sector,
      page,
      limit,
    });

    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

export default router;

