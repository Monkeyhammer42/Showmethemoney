import { Router, type IRouter } from "express";
import { GlobalSearchQueryParams, GlobalSearchResponse } from "@workspace/api-zod";
import { globalSearch } from "@workspace/db/queries";

const router: IRouter = Router();

router.get("/search", async (req, res) => {
  try {
    const params = GlobalSearchQueryParams.parse(req.query);
    const results = await globalSearch(params.q, {
      party: params.party,
      sector: params.sector,
      chamber: params.chamber,
      hasParliament: params.hasParliament,
      hasAppgLinks: params.hasAppgLinks,
    });
    const data = GlobalSearchResponse.parse({ results, query: params.q });
    res.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(400).json({ error: message });
  }
});

export default router;
