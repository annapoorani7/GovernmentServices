import express from "express";
import {
  getServices,
  getServiceById,
  addService,
  updateService,
  deleteService,
} from "../controllers/serviceController.js";
import requireAdminWrite from "../middleware/adminAuth.js";

const router = express.Router();

router.get("/", getServices);
router.get("/:id", getServiceById);
router.post("/", requireAdminWrite, addService);
router.put("/:id", requireAdminWrite, updateService);
router.delete("/:id", requireAdminWrite, deleteService);

export default router;
