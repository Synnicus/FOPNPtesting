import { Router, type IRouter } from "express";
import healthRouter from "./health";
import publicStorageRouter from "./publicStorage";
import myMapsRouter from "./myMaps";
import mapTilesRouter from "./mapTiles";

const router: IRouter = Router();

router.use(healthRouter);
router.use(publicStorageRouter);
router.use(myMapsRouter);
router.use(mapTilesRouter);

export default router;
