import { Router, type IRouter } from "express";
import { getSummary } from "@workspace/db/queries";

const router: IRouter = Router();

router.get("/summary/:type/:slug", async (req, res) => {
  const type = req.params.type;
  if (type !== "person" && type !== "organisation") {
    res.status(404).json({ error: "Not found" });
    return;
  }
  try {
    const s = await getSummary(type, req.params.slug);
    if (!s) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.set("Cache-Control", "public, max-age=300");
    res.json(s);
  } catch (err) {
    console.error("[summary]", err);
    res.status(500).json({ error: "Could not build the summary" });
  }
});

export default router;
