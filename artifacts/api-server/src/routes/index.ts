import { Router, type IRouter } from "express";
import { runVerification } from "@workspace/db/queries/verification";
import healthRouter from "./health";
import autocompleteRouter from "./autocomplete";
import searchRouter from "./search";
import recordsRouter from "./records";
import sourcesRouter from "./sources";
import peopleRouter from "./people";
import organisationsRouter from "./organisations";
import adminIngestRouter from "./admin-ingest";
import adminRecordsRouter from "./admin-records";
import adminVerificationRouter from "./admin-verification";
import patternsRouter from "./patterns";
import analyticsRouter from "./analytics";
import appgsRouter from "./appgs";
import graphRouter from "./graph";
import compareRouter from "./compare";
import operationalRouter from "./operational";
import localRouter from "./local";
import publicRouter from "./public";
import trendingRouter from "./trending";

const router: IRouter = Router();

router.get("/admin/verification", async (req, res) => {
  try {
    const limitPeople = Math.min(100, Math.max(1, parseInt(String(req.query.limitPeople), 10) || 50));
    const limitOrgs = Math.min(100, Math.max(1, parseInt(String(req.query.limitOrgs), 10) || 50));
    const limitRecordGroups = Math.min(100, Math.max(1, parseInt(String(req.query.limitRecordGroups), 10) || 30));
    const limitOrphans = Math.min(500, Math.max(1, parseInt(String(req.query.limitOrphans), 10) || 100));
    const result = await runVerification({ limitPeople, limitOrgs, limitRecordGroups, limitOrphans });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.use(healthRouter);
router.use(autocompleteRouter);
router.use(searchRouter);
router.use(recordsRouter);
router.use(sourcesRouter);
router.use(peopleRouter);
router.use(organisationsRouter);
router.use(adminIngestRouter);
router.use(patternsRouter);
router.use(analyticsRouter);
router.use(appgsRouter);
router.use(graphRouter);
router.use(compareRouter);
router.use(operationalRouter);
router.use(localRouter);
router.use(publicRouter);
router.use(trendingRouter);
router.use(adminRecordsRouter);
router.use(adminVerificationRouter);

export default router;
