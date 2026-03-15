import { Router, type IRouter } from "express";
import { GetRecordsQueryParams, GetRecordsResponse, GetRecordParams, GetRecordResponse } from "@workspace/api-zod";
import { getRecordsIndex, getRecordPageData } from "@workspace/db/queries";

const router: IRouter = Router();

router.get("/records", async (req, res) => {
  try {
    const params = GetRecordsQueryParams.parse(req.query);
    const result = await getRecordsIndex({
      recordType: params.recordType,
      reviewStatus: params.reviewStatus,
      directness: params.directness,
      page: params.page,
      limit: params.limit,
    });
    const data = GetRecordsResponse.parse(result);
    res.json(data);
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

export default router;
