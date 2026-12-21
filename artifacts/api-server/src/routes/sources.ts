import { Router, type IRouter } from "express";
import { GetSourceParams, GetSourceResponse } from "@workspace/api-zod";
import { getSourcePageData, getCoverage } from "@workspace/db/queries";

const router: IRouter = Router();

router.get("/sources/:id", async (req, res) => {
  try {
    const params = GetSourceParams.parse(req.params);
    const source = await getSourcePageData(params.id);
    if (!source) {
      res.status(404).json({ error: "Source not found" });
      return;
    }
    const data = GetSourceResponse.parse(source);
    res.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(400).json({ error: message });
  }
});

/** What the site holds per source (record counts, date ranges, last updated) and what is not included yet. */
router.get("/coverage", async (_req, res) => {
  try {
    res.json(await getCoverage());
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Unknown error" });
  }
});

export default router;
