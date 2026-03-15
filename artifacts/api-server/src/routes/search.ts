import { Router, type IRouter } from "express";
import { GlobalSearchQueryParams, GlobalSearchResponse } from "@workspace/api-zod";
import { globalSearch } from "@workspace/db/queries";

const router: IRouter = Router();

router.get("/search", async (req, res) => {
  try {
    const params = GlobalSearchQueryParams.parse(req.query);
    const results = await globalSearch(params.q);
    const data = GlobalSearchResponse.parse({ results, query: params.q });
    res.json(data);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
