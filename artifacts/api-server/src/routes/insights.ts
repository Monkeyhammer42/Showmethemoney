import { Router, type IRouter } from "express";
import { getTrail, getIndustries, getSecondJobs, getSuggestedLinks, getMoneyOverTime, getOrgVotes, getArchivedInterests, getGlance, getConnectionExamples } from "@workspace/db/queries";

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
router.get("/glance/:type/:slug", async (req, res) => {
  const t = req.params.type;
  if (t !== "person" && t !== "organisation") {
    res.status(404).json({ error: "Not found" });
    return;
  }
  await send(res, "glance")(getGlance(t, req.params.slug));
});
router.get("/connection-examples", async (_req, res) => send(res, "connection-examples")(getConnectionExamples()));
router.get("/industries", async (_req, res) => send(res, "industries")(getIndustries()));
router.get("/second-jobs", async (req, res) => send(res, "second-jobs")(getSecondJobs(typeof req.query.person === "string" ? req.query.person : undefined)));
router.get("/suggested-links", async (_req, res) => send(res, "suggested-links")(getSuggestedLinks()));
router.get("/votes/organisation/:slug", async (req, res) =>
  send(res, "votes")(
    getOrgVotes(req.params.slug, {
      division: Number(req.query.division) || undefined,
      q: typeof req.query.q === "string" ? req.query.q.slice(0, 100) : undefined,
      differOnly: req.query.differ === "1",
    }),
  ),
);
router.get("/archived-interests/:type/:slug", async (req, res) => {
  const t = req.params.type;
  if (t !== "person" && t !== "organisation") return void res.status(404).json({ error: "Not found" });
  return send(res, "archived-interests")(getArchivedInterests(t, req.params.slug));
});
router.get("/money-over-time", async (_req, res) => send(res, "money-over-time")(getMoneyOverTime()));

export default router;
