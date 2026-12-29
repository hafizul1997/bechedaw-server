import { Router } from "express";
import { z } from "zod";

import { requireAuth } from "../../middleware/requireAuth.js";
import { requireRole } from "../../middleware/requireRole.js";
import {
  createCategory,
  deleteCategory,
  getActiveCategories,
  getAllCategories,
  updateCategory,
} from "./category.service.js";

const categoryRouter = Router();
function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

const categorySchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().min(10).max(500),
  image: z.string().url(),
});

const updateCategorySchema = categorySchema.partial().extend({
  isActive: z.boolean().optional(),
}).refine((data) => Object.keys(data).length > 0, {
  message: "At least one field is required",
});

// Public: Get active categories
categoryRouter.get("/", async (_req, res) => {
  try {
    const categories = await getActiveCategories();

    res.status(200).json({
      success: true,
      results: categories.length,
      data: categories,
    });
  } catch (error) {
    console.error("Get categories error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to retrieve categories",
    });
  }
});

// Admin only: Get all categories, including inactive ones
categoryRouter.get(
  "/admin/all",
  requireAuth,
  requireRole("admin"),
  async (_req, res) => {
    try {
      const categories = await getAllCategories();

      res.status(200).json({
        success: true,
        results: categories.length,
        data: categories,
      });
    } catch (error) {
      console.error("Admin get categories error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to retrieve categories",
      });
    }
  },
);

// Admin only: Create category
categoryRouter.post(
  "/",
  requireAuth,
  requireRole("admin"),
  async (req, res) => {
    try {
      const validation = categorySchema.safeParse(req.body);

      if (!validation.success) {
        res.status(400).json({
          success: false,
          message: "Invalid category information",
          errors: validation.error.flatten(),
        });
        return;
      }

      const category = await createCategory(validation.data);

      res.status(201).json({
        success: true,
        message: "Category created successfully",
        data: category,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Category creation failed";

      if (message === "Category already exists" || isDuplicateKeyError(error)) {
        res.status(409).json({ success: false, message });
        return;
      }

      console.error("Create category error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to create category",
      });
    }
  },
);

// Admin only: Update category
categoryRouter.patch(
  "/:id",
  requireAuth,
  requireRole("admin"),
  async (req, res) => {
    try {
      const validation = updateCategorySchema.safeParse(req.body);

      if (!validation.success) {
        res.status(400).json({
          success: false,
          message: "Invalid category information",
          errors: validation.error.flatten(),
        });
        return;
      }

      const category = await updateCategory(String(req.params.id), validation.data);

      res.status(200).json({
        success: true,
        message: "Category updated successfully",
        data: category,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Category update failed";

      if (message === "Invalid category ID" || message === "Category not found") {
        res.status(404).json({ success: false, message });
        return;
      }

      if (message === "Category already exists" || isDuplicateKeyError(error)) {
        res.status(409).json({ success: false, message });
        return;
      }

      console.error("Update category error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to update category",
      });
    }
  },
);

// Admin only: Delete category if no listings are linked
categoryRouter.delete(
  "/:id",
  requireAuth,
  requireRole("admin"),
  async (req, res) => {
    try {
      await deleteCategory(String(req.params.id));

      res.status(200).json({
        success: true,
        message: "Category deleted successfully",
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Category deletion failed";

      if (message === "Invalid category ID" || message === "Category not found") {
        res.status(404).json({ success: false, message });
        return;
      }

      if (message === "Cannot delete a category that has linked listings") {
        res.status(409).json({ success: false, message });
        return;
      }

      console.error("Delete category error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to delete category",
      });
    }
  },
);

export default categoryRouter;

