import { Router, type IRouter } from "express";
import { adminAuthMiddleware } from "../middleware/adminAuth";
import adminAuthRouter from "./admin-auth";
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
import adminIssueReportsRouter from "./admin-issue-reports";
import adminEntityFlagsRouter from "./admin-entity-flags";
import patternsRouter from "./patterns";
import analyticsRouter from "./analytics";
import appgsRouter from "./appgs";
import graphRouter from "./graph";
import compareRouter from "./compare";
import operationalRouter from "./operational";
import localRouter from "./local";
import publicRouter from "./public";
import trendingRouter from "./trending";
import extrasRouter from "./extras";
import connectionsRouter from "./connections";
import feedsRouter from "./feeds";
import departmentsRouter from "./departments";
import crossChecksRouter from "./crosschecks";
import summaryRouter from "./summary";
import insightsRouter from "./insights";

const router: IRouter = Router();

router.use(adminAuthRouter);

router.use((req, res, next) => {
  if (!req.path.startsWith("/admin")) {
    next();
    return;
  }
  if (req.path === "/admin/auth/login" && req.method === "POST") {
    next();
    return;
  }
  adminAuthMiddleware(req, res, next);
});

router.use(healthRouter);
router.use(extrasRouter);
router.use(connectionsRouter);
router.use(feedsRouter);
router.use(departmentsRouter);
router.use(crossChecksRouter);
router.use(summaryRouter);
router.use(insightsRouter);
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
router.use(adminIssueReportsRouter);
router.use(adminEntityFlagsRouter);

export default router;
