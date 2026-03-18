import { Router, type IRouter } from "express";
import healthRouter from "./health";
import autocompleteRouter from "./autocomplete";
import searchRouter from "./search";
import recordsRouter from "./records";
import sourcesRouter from "./sources";
import peopleRouter from "./people";
import organisationsRouter from "./organisations";
import adminIngestRouter from "./admin-ingest";
import adminRecordsRouter from "./admin-records";
import patternsRouter from "./patterns";

const router: IRouter = Router();

router.use(healthRouter);
router.use(autocompleteRouter);
router.use(searchRouter);
router.use(recordsRouter);
router.use(sourcesRouter);
router.use(peopleRouter);
router.use(organisationsRouter);
router.use(adminIngestRouter);
router.use(patternsRouter);
router.use(adminRecordsRouter);

export default router;
