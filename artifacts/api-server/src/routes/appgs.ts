import { Router, type IRouter } from "express";
import { getAppgProfilePageData, getAppgAssociatedOrganisations } from "@workspace/db/queries";

const router: IRouter = Router();

router.get("/appgs/:slug", async (req, res) => {
  try {
    const slug = String(req.params.slug ?? "");
    if (!slug) {
      res.status(400).json({ error: "slug is required" });
      return;
    }
    const appg = await getAppgProfilePageData(slug);
    if (!appg) {
      res.status(404).json({ error: "APPG not found" });
      return;
    }
    res.json(appg);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/appgs/:slug/associated-organisations", async (req, res) => {
  try {
    const slug = String(req.params.slug ?? "");
    if (!slug) {
      res.status(400).json({ error: "slug is required" });
      return;
    }

    const result = await getAppgAssociatedOrganisations(slug);
    if (!result) {
      res.status(404).json({ error: "APPG not found" });
      return;
    }

    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

export default router;

