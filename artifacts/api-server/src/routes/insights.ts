import { Router, type IRouter } from "express";
import { getTrail, getIndustries, getSecondJobs, getSuggestedLinks, getMoneyOverTime } from "@workspace/db/queries";

const router: IRouter = Router();

const send = (res: any, name: string) => async (p: Promise<unknown>) => {
  try {
    const data = await p;
    if (data == null) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.set("Cache-Control", "public, max-age=300");
    res.json({ data });
  } catch (err) {
    console.error(`[${name}]`, err);
    res.status(500).json({ error: "Could not load this" });
  }
};

router.get("/trail/:type/:slug", async (req, res) => {
  const t = req.params.type;
  if (t !== "person" && t !== "organisation") {
    res.status(404).json({ error: "Not found" });
    return;
  }
  await send(res, "trail")(getTrail(t, req.params.slug));
});
router.get("/industries", async (_req, res) => send(res, "industries")(getIndustries()));
router.get("/second-jobs", async (req, res) => send(res, "second-jobs")(getSecondJobs(typeof req.query.person === "string" ? req.query.person : undefined)));
router.get("/suggested-links", async (_req, res) => send(res, "suggested-links")(getSuggestedLinks()));
router.get("/money-over-time", async (_req, res) => send(res, "money-over-time")(getMoneyOverTime()));

export default router;
