import express from "express";
import {
  getCategories,
  addCategory,
  updateCategory,
  deleteCategory,
} from "../controllers/categoryController.js";
import requireAdminWrite from "../middleware/adminAuth.js";

const router = express.Router();

router.get("/", getCategories);
router.post("/", requireAdminWrite, addCategory);
router.put("/:id", requireAdminWrite, updateCategory);
router.delete("/:id", requireAdminWrite, deleteCategory);

export default router;
