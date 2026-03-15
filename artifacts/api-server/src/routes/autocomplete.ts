import { Router, type IRouter } from "express";
import { GetAutocompleteQueryParams, GetAutocompleteResponse } from "@workspace/api-zod";
import { getAutocompleteSuggestions } from "@workspace/db/queries";

const router: IRouter = Router();

router.get("/autocomplete", async (req, res) => {
  try {
    const params = GetAutocompleteQueryParams.parse(req.query);
    const suggestions = await getAutocompleteSuggestions(params.q);
    const data = GetAutocompleteResponse.parse({ suggestions });
    res.json(data);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
