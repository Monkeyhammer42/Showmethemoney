import { Router, type IRouter } from "express";
import {
  getSameDayClusters,
  getBurstActivity,
  getEdgeVolatility,
  getTimelineCombined,
  getRoleSwitching,
  getTemporalGaps,
  getFilingBehaviour,
  getCentralPeople,
  getCentralOrganisations,
} from "@workspace/db/queries";

const router: IRouter = Router();

function parseEntityType(v: unknown): "person" | "organisation" | "appg" {
  const s = Array.isArray(v) ? v[0] : (v as string | undefined);
  const vLower = (s ?? "").toLowerCase();
  if (vLower === "person") return "person";
  if (vLower === "organisation" || vLower === "organization") return "organisation";
  if (vLower === "appg") return "appg";
  return "person";
}

function parseNumber(v: unknown, fallback: number) {
  const raw = Array.isArray(v) ? v[0] : v;
  const n = raw == null ? NaN : parseInt(String(raw), 10);
  return Number.isFinite(n) ? n : fallback;
}

function parseRecordTypes(req: any): string[] | undefined {
  const rtSingle = req.query.recordType;
  const rts = req.query.recordTypes;
  if (rtSingle) {
    const v = Array.isArray(rtSingle) ? rtSingle[0] : rtSingle;
    return [String(v)];
  }
  if (rts) {
    const raw = Array.isArray(rts) ? rts : [rts];
    // Support `recordTypes=a,b,c` as a comma-separated list.
    return raw
      .flatMap((x) => String(x).split(","))
      .map((x) => x.trim())
      .filter(Boolean);
  }
  return undefined;
}

router.get("/analytics/same-day", async (req, res) => {
  try {
    const entityType = parseEntityType(req.query.entityType);
    const entityId = parseNumber(req.query.entityId, 0);
    if (!entityId) {
      res.status(400).json({ error: "entityId is required" });
      return;
    }
    const limit = parseNumber(req.query.limit, 8);
    const recordTypes = parseRecordTypes(req);

    const result = await getSameDayClusters({
      entityType,
      entityId,
      recordTypes,
      limit: limit > 0 ? limit : 8,
    });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/analytics/burst-activity", async (req, res) => {
  try {
    const entityType = parseEntityType(req.query.entityType);
    const entityId = parseNumber(req.query.entityId, 0);
    if (!entityId) {
      res.status(400).json({ error: "entityId is required" });
      return;
    }
    const windowDays = parseNumber(req.query.windowDays, 30);
    const topLimit = parseNumber(req.query.topLimit, 3);
    const bucketGranularity = String(req.query.bucketGranularity ?? "month");
    const recordTypes = parseRecordTypes(req);

    const result = await getBurstActivity({
      entityType,
      entityId,
      recordTypes,
      windowDays: windowDays > 0 ? windowDays : 30,
      topLimit: topLimit > 0 ? topLimit : 3,
      bucketGranularity: bucketGranularity === "week" ? "week" : "month",
    });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/analytics/edge-volatility", async (req, res) => {
  try {
    const fromType = parseEntityType(req.query.fromType);
    const toType = parseEntityType(req.query.toType);
    const fromId = parseNumber(req.query.fromId, 0);
    const toId = parseNumber(req.query.toId, 0);
    if (!fromId || !toId) {
      res.status(400).json({ error: "fromId and toId are required" });
      return;
    }
    const relationTypeRaw = req.query.relationType;
    const relationType = relationTypeRaw ? String(Array.isArray(relationTypeRaw) ? relationTypeRaw[0] : relationTypeRaw) : undefined;
    const limitExamples = parseNumber(req.query.limitExamples, 5);

    const result = await getEdgeVolatility({
      fromType,
      fromId,
      toType,
      toId,
      relationType,
      limitExamples: limitExamples > 0 ? limitExamples : 5,
    });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/timeline/combined", async (req, res) => {
  try {
    const entityType = parseEntityType(req.query.entityType);
    const entityId = parseNumber(req.query.entityId, 0);
    if (!entityId) {
      res.status(400).json({ error: "entityId is required" });
      return;
    }
    const limit = parseNumber(req.query.limit, 80);
    const recordTypes = parseRecordTypes(req);
    const timeWindowRaw = req.query.timeWindow;
    const timeWindow = Array.isArray(timeWindowRaw) ? timeWindowRaw[0] : timeWindowRaw;

    const result = await getTimelineCombined({
      entityType,
      entityId,
      recordTypes,
      timeWindow: timeWindow === "12m" || timeWindow === "3y" || timeWindow === "all" ? timeWindow : "all",
      limit: limit > 0 ? limit : 80,
    });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/analytics/role-switching", async (req, res) => {
  try {
    const entityType = parseEntityType(req.query.entityType);
    const entityId = parseNumber(req.query.entityId, 0);
    if (!entityId) {
      res.status(400).json({ error: "entityId is required" });
      return;
    }
    const recordTypes = parseRecordTypes(req);
    const timeWindowRaw = req.query.timeWindow;
    const timeWindow = Array.isArray(timeWindowRaw) ? timeWindowRaw[0] : timeWindowRaw;

    const limitBuckets = parseNumber(req.query.limitBuckets, 24);
    const result = await getRoleSwitching({
      entityType,
      entityId,
      recordTypes,
      timeWindow: timeWindow === "12m" || timeWindow === "3y" || timeWindow === "all" ? timeWindow : "all",
      bucket: "month",
      limitBuckets: limitBuckets > 0 ? limitBuckets : 24,
    });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/analytics/temporal-gaps", async (req, res) => {
  try {
    const entityType = parseEntityType(req.query.entityType);
    const entityId = parseNumber(req.query.entityId, 0);
    if (!entityId) {
      res.status(400).json({ error: "entityId is required" });
      return;
    }
    const recordTypes = parseRecordTypes(req);
    const timeWindowRaw = req.query.timeWindow;
    const timeWindow = Array.isArray(timeWindowRaw) ? timeWindowRaw[0] : timeWindowRaw;
    const limitPerType = parseNumber(req.query.limitPerType, 5);

    const result = await getTemporalGaps({
      entityType,
      entityId,
      recordTypes,
      timeWindow: timeWindow === "12m" || timeWindow === "3y" || timeWindow === "all" ? timeWindow : "all",
      limitPerType: limitPerType > 0 ? limitPerType : 5,
    });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/analytics/filing-behaviour", async (req, res) => {
  try {
    const entityType = parseEntityType(req.query.entityType);
    const entityId = parseNumber(req.query.entityId, 0);
    if (!entityId) {
      res.status(400).json({ error: "entityId is required" });
      return;
    }
    const recordTypes = parseRecordTypes(req);
    const timeWindowRaw = req.query.timeWindow;
    const timeWindow = Array.isArray(timeWindowRaw) ? timeWindowRaw[0] : timeWindowRaw;

    const result = await getFilingBehaviour({
      entityType,
      entityId,
      recordTypes,
      timeWindow: timeWindow === "12m" || timeWindow === "3y" || timeWindow === "all" ? timeWindow : "all",
    });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/analytics/central-entities", async (req, res) => {
  try {
    const type = String(req.query.type ?? "person").toLowerCase();
    const limit = parseNumber(req.query.limit, 10);
    if (type === "organisation" || type === "organization") {
      const orgs = await getCentralOrganisations({ limit: Math.min(50, limit) });
      res.json({ type: "organisation", entities: orgs });
    } else {
      const people = await getCentralPeople({ limit: Math.min(50, limit) });
      res.json({ type: "person", entities: people });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

export default router;

