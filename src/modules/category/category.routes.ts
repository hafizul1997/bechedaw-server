import { Router } from "express";
import { z } from "zod";

import { requireAuth } from "../../middleware/requireAuth.js";
import { requireRole } from "../../middleware/requireRole.js";
import {
  createCategory,
  getActiveCategories,
} from "./category.service.js";

const categoryRouter = Router();

const categorySchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().min(10).max(500),
  image: z.string().url(),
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

      if (message === "Category already exists") {
        res.status(409).json({
          success: false,
          message,
        });
        return;
      }

      console.error("Create category error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to create category",
      });
    }
  }
);

export default categoryRouter;