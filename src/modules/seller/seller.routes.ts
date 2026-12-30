
import { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import { ObjectId } from "mongodb";

import { requireAuth } from "../../middleware/requireAuth.js";
import { requireRole } from "../../middleware/requireRole.js";
import { getDatabase } from "../../config/database.js";
import {
  createSellerApplication,
  getSellerApplicationStatus,
  getSellerStats,
} from "./seller.service.js";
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

const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  image: z.string().url().nullable().optional(),
}).strict().refine((data) => Object.keys(data).length > 0, {
  message: "At least one profile field is required",
});

/**
 * Allows a logged-in buyer or seller to check their seller application status.
 * Unlike requireRole("seller"), this also allows pending and rejected sellers.
 */
async function requireApplicationStatusAccess(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const auth = res.locals.auth;

    if (!auth || typeof auth.sub !== "string") {
      res.status(401).json({
        success: false,
        message: "Authentication required",
      });
      return;
    }

    if (!ObjectId.isValid(auth.sub)) {
      res.status(400).json({
        success: false,
        message: "Invalid user ID",
      });
      return;
    }

    const database = getDatabase();

    const user = await database.collection("user").findOne(
      { _id: new ObjectId(auth.sub) },
      {
        projection: {
          role: 1,
          sellerStatus: 1,
          banned: 1,
          banExpires: 1,
        },
      }
    );

    if (!user) {
      res.status(401).json({
        success: false,
        message: "User not found",
      });
      return;
    }

    const banExpiresAt =
      user.banExpires == null ? null : new Date(user.banExpires).getTime();

    if (
      user.banned === true &&
      (banExpiresAt === null ||
        !Number.isFinite(banExpiresAt) ||
        banExpiresAt > Date.now())
    ) {
      res.status(403).json({
        success: false,
        message: "Your account is banned",
      });
      return;
    }
    const allowedRoles = ["buyer", "user", "seller"];

    if (
      typeof user.role !== "string" ||
      !allowedRoles.includes(user.role)
    ) {
      res.status(403).json({
        success: false,
        message: "You do not have permission to access this resource",
      });
      return;
    }

    res.locals.currentUser = {
      id: auth.sub,
      email: auth.email,
      role: user.role,
      sellerStatus: user.sellerStatus,
    };

    next();
  } catch (error) {
    console.error("Seller application access verification failed:", error);

    res.status(500).json({
      success: false,
      message: "Failed to verify application access",
    });
  }
}

// Get logged-in seller dashboard statistics
sellerRouter.get(
  "/stats",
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

      const stats = await getSellerStats(sellerId);

      res.status(200).json({
        success: true,
        message: "Seller statistics retrieved successfully",
        data: stats,
      });
    } catch (error) {
      console.error("Get seller statistics error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to retrieve seller statistics",
      });
    }
  }
);

// Get logged-in seller profile
sellerRouter.get(
  "/profile",
  requireAuth,
  requireRole("seller"),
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
            sellerStatus: 1,
            createdAt: 1,
          },
        }
      );

      if (!profile) {
        res.status(404).json({
          success: false,
          message: "Seller profile not found",
        });
        return;
      }

      res.status(200).json({
        success: true,
        message: "Seller profile retrieved successfully",
        data: profile,
      });
    } catch (error) {
      console.error("Get seller profile error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to retrieve seller profile",
      });
    }
  }
);

// Update logged-in seller profile
sellerRouter.patch(
  "/profile",
  requireAuth,
  requireRole("seller"),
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
          message: "Seller profile not found",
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
            sellerStatus: 1,
            createdAt: 1,
            updatedAt: 1,
          },
        }
      );

      res.status(200).json({
        success: true,
        message: "Seller profile updated successfully",
        data: updatedProfile,
      });
    } catch (error) {
      console.error("Update seller profile error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to update seller profile",
      });
    }
  }
);

// Get logged-in user's latest seller application status
// Allows buyer, user, and pending/approved/rejected seller accounts.
sellerRouter.get(
  "/application-status",
  requireAuth,
  requireApplicationStatusAccess,
  async (_req, res) => {
    try {
      const userId = res.locals.currentUser.id;

      const application = await getSellerApplicationStatus(userId);

      if (!application) {
        res.status(404).json({
          success: false,
          message: "No seller application found",
        });
        return;
      }

      res.status(200).json({
        success: true,
        message: "Seller application status retrieved successfully",
        data: application,
      });
    } catch (error) {
      console.error("Get seller application status error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to retrieve seller application status",
      });
    }
  }
);

// Submit seller application
// Legacy buyer and new user roles are both accepted.
sellerRouter.post(
  "/apply",
  requireAuth,
  requireApplicationStatusAccess,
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

      // Support both old buyer accounts and new user accounts.
      const canApply = user && (
        ["buyer", "user"].includes(user.role) ||
        (user.role === "seller" && user.sellerStatus === "pending")
      );

      if (!canApply) {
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

// Get logged-in seller's own listings with search, filter and pagination
sellerRouter.get(
  "/my-listings",
  requireAuth,
  requireRole("seller"),
  async (req, res) => {
    try {
      const sellerId = res.locals.currentUser.id;

      if (!ObjectId.isValid(sellerId)) {
        res.status(400).json({
          success: false,
          message: "Invalid seller ID",
        });
        return;
      }

      const allowedStatuses = [
        "pending",
        "approved",
        "rejected",
        "sold",
        "active",
      ];

      const status =
        typeof req.query.status === "string"
          ? req.query.status
          : undefined;

      const search =
        typeof req.query.q === "string"
          ? req.query.q.trim()
          : "";

      const page = Number(req.query.page ?? 1);
      const limit = Number(req.query.limit ?? 10);

      if (status && !allowedStatuses.includes(status)) {
        res.status(400).json({
          success: false,
          message: "Invalid listing status",
        });
        return;
      }

      if (
        !Number.isInteger(page) ||
        page < 1 ||
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > 50
      ) {
        res.status(400).json({
          success: false,
          message: "Invalid pagination values",
        });
        return;
      }

      const database = getDatabase();

      const filter: {
        sellerId: ObjectId;
        status?: string;
        title?: { $regex: string; $options: string };
      } = {
        sellerId: new ObjectId(sellerId),
      };

      if (status) {
        filter.status = status;
      }

      if (search) {
        const escapedSearch = search.replace(
          /[.*+?^${}()|[\]\\]/g,
          "\\$&"
        );

        filter.title = {
          $regex: escapedSearch,
          $options: "i",
        };
      }

      const skip = (page - 1) * limit;

      const [listings, total] = await Promise.all([
        database
          .collection("listings")
          .find(filter)
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .toArray(),

        database.collection("listings").countDocuments(filter),
      ]);

      res.status(200).json({
        success: true,
        results: listings.length,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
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

      if (
        message === "Invalid listing or seller ID" ||
        message === "Invalid category ID" ||
        message === "Category not found or inactive"
      ) {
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
