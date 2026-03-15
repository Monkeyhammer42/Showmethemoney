import { Router, type IRouter } from "express";
import { GetSourceParams, GetSourceResponse } from "@workspace/api-zod";
import { getSourcePageData } from "@workspace/db/queries";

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

export default router;
