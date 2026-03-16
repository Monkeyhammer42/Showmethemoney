import { Router, type IRouter } from "express";
import { getOrganisationProfilePageData } from "@workspace/db/queries";

const router: IRouter = Router();

router.get("/organisations/:slug", async (req, res) => {
  try {
    const slug = req.params.slug as string;
    if (!slug) {
      res.status(400).json({ error: "Slug is required" });
      return;
    }
    const organisation = await getOrganisationProfilePageData(slug);
    if (!organisation) {
      res.status(404).json({ error: "Organisation not found" });
      return;
    }
    res.json(organisation);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

export default router;
