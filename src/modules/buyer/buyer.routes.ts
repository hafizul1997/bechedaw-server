import { Router } from "express";
import { z } from "zod";
import { ObjectId } from "mongodb";

import { requireAuth } from "../../middleware/requireAuth.js";
import { requireRole } from "../../middleware/requireRole.js";
import { getDatabase } from "../../config/database.js";

const buyerRouter = Router();

const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  image: z.string().url().nullable().optional(),
}).strict().refine((data) => Object.keys(data).length > 0, {
  message: "At least one profile field is required",
});

// Get logged-in buyer profile
buyerRouter.get(
  "/profile",
  requireAuth,
  requireRole("buyer"),
  async (_req, res) => {
    try {
      const userId = res.locals.currentUser.id;

      if (!ObjectId.isValid(userId)) {
        res.status(400).json({
          success: false,
          message: "Invalid user ID",
        });
        return;
      }

      const database = getDatabase();

      const profile = await database.collection("user").findOne(
        { _id: new ObjectId(userId) },
        {
          projection: {
            name: 1,
            email: 1,
            image: 1,
            role: 1,
            createdAt: 1,
          },
        }
      );

      if (!profile) {
        res.status(404).json({
          success: false,
          message: "Buyer profile not found",
        });
        return;
      }

      res.status(200).json({
        success: true,
        message: "Buyer profile retrieved successfully",
        data: profile,
      });
    } catch (error) {
      console.error("Get buyer profile error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to retrieve buyer profile",
      });
    }
  }
);

// Update logged-in buyer profile
buyerRouter.patch(
  "/profile",
  requireAuth,
  requireRole("buyer"),
  async (req, res) => {
    try {
      const validation = updateProfileSchema.safeParse(req.body);

      if (!validation.success) {
        res.status(400).json({
          success: false,
          message: "Invalid profile information",
          errors: validation.error.flatten(),
        });
        return;
      }

      const userId = res.locals.currentUser.id;

      if (!ObjectId.isValid(userId)) {
        res.status(400).json({
          success: false,
          message: "Invalid user ID",
        });
        return;
      }

      const database = getDatabase();

      const result = await database.collection("user").updateOne(
        { _id: new ObjectId(userId) },
        {
          $set: {
            ...validation.data,
            updatedAt: new Date(),
          },
        }
      );

      if (result.matchedCount === 0) {
        res.status(404).json({
          success: false,
          message: "Buyer profile not found",
        });
        return;
      }

      const updatedProfile = await database.collection("user").findOne(
        { _id: new ObjectId(userId) },
        {
          projection: {
            name: 1,
            email: 1,
            image: 1,
            role: 1,
            createdAt: 1,
            updatedAt: 1,
          },
        }
      );

      res.status(200).json({
        success: true,
        message: "Buyer profile updated successfully",
        data: updatedProfile,
      });
    } catch (error) {
      console.error("Update buyer profile error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to update buyer profile",
      });
    }
  }
);

export default buyerRouter;