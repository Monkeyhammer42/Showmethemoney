import { Router, type IRouter } from "express";
import { GetRecordsQueryParams, GetRecordParams, GetRecordResponse } from "@workspace/api-zod";
import { getDonationParties, getRecordsIndex, getRecordPageData, getRecordLineageData, getRecordRawSnippetData, getRecordRawFullData } from "@workspace/db/queries";
import { pool } from "@workspace/db";

const router: IRouter = Router();

function normalizeQueryDate(v: unknown): string | undefined {
  if (v == null || v === "") return undefined;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "string") return v.slice(0, 10);
  return undefined;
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
      dateFrom: normalizeQueryDate(params.dateFrom),
      dateTo: normalizeQueryDate(params.dateTo),
      sector: params.sector,
      party: params.party,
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

router.get("/records-parties", async (_req, res) => {
  try {
    res.json({ data: await getDonationParties() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Unknown error" });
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

/** When this record was first and last read from its source, and whether it is still listed. */
router.get("/records/:id/listing", async (req, res) => {
  try {
    const id = parseInt(String(req.params.id ?? "0"), 10);
    if (!Number.isFinite(id) || id <= 0) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const { rows } = await pool.query(
      `select created_at as "firstSeen", last_seen_at as "lastSeen", is_active as "stillListed"
         from records where id = $1 and review_status in ('auto_ingested','human_checked','corrected')`,
      [id],
    );
    if (!rows[0]) {
      res.status(404).json({ error: "Record not found" });
      return;
    }
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Unknown error" });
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
