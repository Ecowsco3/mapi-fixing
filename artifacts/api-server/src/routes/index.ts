import { Router, type IRouter } from "express";
import healthRouter from "./health";
import ecowscoRouter from "./ecowsco";

const router: IRouter = Router();

router.use(healthRouter);
router.use(ecowscoRouter);

export default router;
