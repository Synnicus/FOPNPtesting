import { Router, type IRouter } from "express";
import healthRouter from "./health";
import publicStorageRouter from "./publicStorage";
import myMapsRouter from "./myMaps";
import mapTilesRouter from "./mapTiles";
import discordRouter from "./discord";

const router: IRouter = Router();

router.use(healthRouter);
router.use(publicStorageRouter);
router.use(myMapsRouter);
router.use(mapTilesRouter);
router.use(discordRouter);

export default router;
