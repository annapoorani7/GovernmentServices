import express from "express";
import { getHealthStatus, getLiveness, getReadiness } from "../controllers/healthController.js";

const router = express.Router();

router.get("/", getHealthStatus);
router.get("/liveness", getLiveness);
router.get("/readiness", getReadiness);

export default router;
