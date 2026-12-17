
import { Router } from "express";
import { z } from "zod";
import { ObjectId } from "mongodb";

import { requireAuth } from "../../middleware/requireAuth.js";
import { requireRole } from "../../middleware/requireRole.js";
import { getDatabase } from "../../config/database.js";
import { createSellerApplication } from "./seller.service.js";
import { updateSellerListing } from "../listing/listing.service.js";
import { deleteSellerListing } from "../listing/listing.service.js";
const sellerRouter = Router();

const applicationSchema = z.object({
  businessName: z.string().trim().min(2).max(100),
  businessDescription: z.string().trim().min(20).max(1000),
  nidOrDocument: z.string().trim().min(1).max(500),
});

const updateListingSchema = z.object({
  title: z.string().trim().min(3).max(150).optional(),
  description: z.string().trim().min(20).max(3000).optional(),
  images: z.array(z.string().url()).min(1).max(10).optional(),
  price: z.number().positive().optional(),
  categoryId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
  condition: z.enum(["new", "like-new", "used", "refurbished"]).optional(),
  location: z.string().trim().min(2).max(150).optional(),
}).refine((data) => Object.keys(data).length > 0, {
  message: "At least one field is required",
});

// Submit seller application
sellerRouter.post(
  "/apply",
  requireAuth,
  requireRole("buyer"),
  async (req, res) => {
    try {
      const validation = applicationSchema.safeParse(req.body);

      if (!validation.success) {
        res.status(400).json({
          success: false,
          message: "Invalid application information",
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

      const user = await database.collection("user").findOne({
        _id: new ObjectId(userId),
      });

      if (!user || user.role !== "buyer") {
        res.status(403).json({
          success: false,
          message: "Only buyers can apply to become sellers",
        });
        return;
      }

      const application = await createSellerApplication({
        userId,
        ...validation.data,
      });

      res.status(201).json({
        success: true,
        message: "Seller application submitted successfully",
        data: application,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Application failed";

      if (message.includes("already have a pending")) {
        res.status(409).json({
          success: false,
          message,
        });
        return;
      }

      console.error("Seller application error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to submit seller application",
      });
    }
  }
);

// Delete seller's own listing
sellerRouter.delete(
  "/my-listings/:id",
  requireAuth,
  requireRole("seller"),
  async (req, res) => {
    try {
      const id = req.params.id;

      if (typeof id !== "string" || !ObjectId.isValid(id)) {
        res.status(400).json({
          success: false,
          message: "Invalid listing ID",
        });
        return;
      }

      const sellerId = res.locals.currentUser.id;

      const result = await deleteSellerListing(id, sellerId);

      res.status(200).json({
        success: true,
        message: "Listing deleted successfully",
        data: result,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Listing deletion failed";

      if (message.includes("Listing not found")) {
        res.status(404).json({
          success: false,
          message,
        });
        return;
      }

      if (message === "Invalid listing or seller ID") {
        res.status(400).json({
          success: false,
          message,
        });
        return;
      }

      console.error("Delete seller listing error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to delete listing",
      });
    }
  }
);

// Get logged-in seller's own listings
sellerRouter.get(
  "/my-listings",
  requireAuth,
  requireRole("seller"),
  async (_req, res) => {
    try {
      const sellerId = res.locals.currentUser.id;

      if (!ObjectId.isValid(sellerId)) {
        res.status(400).json({
          success: false,
          message: "Invalid seller ID",
        });
        return;
      }

      const database = getDatabase();

      const listings = await database
        .collection("listings")
        .find({
          sellerId: new ObjectId(sellerId),
        })
        .sort({ createdAt: -1 })
        .toArray();

      res.status(200).json({
        success: true,
        results: listings.length,
        data: listings,
      });
    } catch (error) {
      console.error("Get seller listings error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to retrieve your listings",
      });
    }
  }
);

// Update seller's own listing
sellerRouter.patch(
  "/my-listings/:id",
  requireAuth,
  requireRole("seller"),
  async (req, res) => {
    try {
      const id = req.params.id;

      if (typeof id !== "string" || !ObjectId.isValid(id)) {
        res.status(400).json({
          success: false,
          message: "Invalid listing ID",
        });
        return;
      }

      const validation = updateListingSchema.safeParse(req.body);

      if (!validation.success) {
        res.status(400).json({
          success: false,
          message: "Invalid listing information",
          errors: validation.error.flatten(),
        });
        return;
      }

      const sellerId = res.locals.currentUser.id;

      const listing = await updateSellerListing(
        id,
        sellerId,
        validation.data
      );

      res.status(200).json({
        success: true,
        message: "Listing updated successfully and submitted for admin approval",
        data: listing,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Listing update failed";

      if (message === "Invalid listing or seller ID" ||
          message === "Invalid category ID" ||
          message === "Category not found or inactive") {
        res.status(400).json({
          success: false,
          message,
        });
        return;
      }

      if (message.includes("Listing not found")) {
        res.status(404).json({
          success: false,
          message,
        });
        return;
      }

      console.error("Update seller listing error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to update listing",
      });
    }
  }
);

export default sellerRouter;
