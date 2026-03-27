import { Router, type IRouter } from "express";
import { GetRecordsQueryParams, GetRecordParams, GetRecordResponse } from "@workspace/api-zod";
import { getRecordsIndex, getRecordPageData, getRecordLineageData, getRecordRawSnippetData, getRecordRawFullData } from "@workspace/db/queries";

const router: IRouter = Router();

/** Express query values are always strings; empty string should mean “no filter”. */
function queryStringOrUndefined(v: unknown): string | undefined {
  if (v == null) return undefined;
  const s = Array.isArray(v) ? String(v[0]) : String(v);
  const t = s.trim();
  return t === "" ? undefined : t;
}

router.get("/records", async (req, res) => {
  try {
    const params = GetRecordsQueryParams.parse(req.query);
    const result = await getRecordsIndex({
      recordType: params.recordType,
      reviewStatus: params.reviewStatus,
      directness: params.directness,
      amountMin: params.amountMin,
      amountMax: params.amountMax,
      dateFrom: queryStringOrUndefined(params.dateFrom),
      dateTo: queryStringOrUndefined(params.dateTo),
      sector: queryStringOrUndefined(params.sector),
      page: params.page,
      limit: params.limit,
    });
    // Return raw to preserve enriched amounts (parse can strip them)
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(400).json({ error: message });
  }
});

router.get("/records/:id", async (req, res) => {
  try {
    const params = GetRecordParams.parse(req.params);
    const record = await getRecordPageData(params.id);
    if (!record) {
      res.status(404).json({ error: "Record not found" });
      return;
    }
    const data = GetRecordResponse.parse(record);
    res.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(400).json({ error: message });
  }
});

router.get("/records/:id/lineage", async (req, res) => {
  try {
    const id = parseInt(String(req.params.id ?? "0"), 10);
    if (!Number.isFinite(id) || id <= 0) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const lineage = await getRecordLineageData(id);
    if (!lineage) {
      res.status(404).json({ error: "Record not found" });
      return;
    }
    res.json(lineage);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/records/:id/raw-snippet", async (req, res) => {
  try {
    const id = parseInt(String(req.params.id ?? "0"), 10);
    if (!Number.isFinite(id) || id <= 0) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const maxCharsRaw = req.query.maxChars;
    const maxChars = Array.isArray(maxCharsRaw) ? parseInt(String(maxCharsRaw[0]), 10) : parseInt(String(maxCharsRaw ?? ""), 10);
    const rawSnippet = await getRecordRawSnippetData(id, { maxChars: Number.isFinite(maxChars) ? maxChars : undefined });
    if (!rawSnippet) {
      res.status(404).json({ error: "Record not found" });
      return;
    }
    res.json(rawSnippet);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/records/:id/raw", async (req, res) => {
  try {
    const id = parseInt(String(req.params.id ?? "0"), 10);
    if (!Number.isFinite(id) || id <= 0) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const raw = await getRecordRawFullData(id);
    if (!raw) {
      res.status(404).json({ error: "Record not found" });
      return;
    }
    res.json(raw);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

export default router;
