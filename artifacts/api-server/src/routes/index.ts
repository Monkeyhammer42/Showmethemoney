import { Router, type IRouter } from "express";
import healthRouter from "./health";
import autocompleteRouter from "./autocomplete";
import searchRouter from "./search";
import recordsRouter from "./records";
import sourcesRouter from "./sources";
import peopleRouter from "./people";
import adminIngestRouter from "./admin-ingest";

const router: IRouter = Router();

router.use(healthRouter);
router.use(autocompleteRouter);
router.use(searchRouter);
router.use(recordsRouter);
router.use(sourcesRouter);
router.use(peopleRouter);
router.use(adminIngestRouter);

export default router;
