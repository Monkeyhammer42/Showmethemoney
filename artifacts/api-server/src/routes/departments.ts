import { Router, type IRouter } from "express";
import { listDepartments, getDepartment } from "@workspace/db/queries";

const router: IRouter = Router();

router.get("/departments", async (_req, res) => {
  try {
    res.set("Cache-Control", "public, max-age=300");
    res.json({ departments: await listDepartments() });
  } catch (err) {
    console.error("[departments]", err);
    res.status(500).json({ error: "Could not load departments" });
  }
});

router.get("/departments/:slug", async (req, res) => {
  try {
    const d = await getDepartment(req.params.slug);
    if (!d) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.set("Cache-Control", "public, max-age=300");
    res.json(d);
  } catch (err) {
    console.error("[departments/:slug]", err);
    res.status(500).json({ error: "Could not load this department" });
  }
});

export default router;
