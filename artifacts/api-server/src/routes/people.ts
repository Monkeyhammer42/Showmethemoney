import { Router, type IRouter } from "express";
import { GetPersonBySlugParams, GetPersonBySlugResponse } from "@workspace/api-zod";
import { getPersonProfilePageData, getPersonInsights } from "@workspace/db/queries";

const router: IRouter = Router();

router.get("/people/:slug/insights", async (req, res) => {
  try {
    const params = GetPersonBySlugParams.parse(req.params);
    const insights = await getPersonInsights(params.slug);
    if (!insights) {
      res.status(404).json({ error: "Person not found" });
      return;
    }
    res.json(insights);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(400).json({ error: message });
  }
});

router.get("/people/:slug", async (req, res) => {
  try {
    const params = GetPersonBySlugParams.parse(req.params);
    const person = await getPersonProfilePageData(params.slug);
    if (!person) {
      res.status(404).json({ error: "Person not found" });
      return;
    }
    const data = GetPersonBySlugResponse.parse(person);
    res.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(400).json({ error: message });
  }
});

export default router;
