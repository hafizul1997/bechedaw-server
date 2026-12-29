
import { Router } from "express";
import { z } from "zod";
import { ObjectId } from "mongodb";

import { requireAuth } from "../../middleware/requireAuth.js";
import { requireRole } from "../../middleware/requireRole.js";
import { client, getDatabase } from "../../config/database.js";
const adminRouter = Router();

// Get all seller applications
adminRouter.get(
  "/seller-applications",
  requireAuth,
  requireRole("admin"),
  async (_req, res) => {
    try {
      const applications = await getDatabase()
        .collection("sellerApplications")
        .find({})
        .sort({ createdAt: -1 })
        .toArray();

      res.status(200).json({
        success: true,
        data: applications,
      });
    } catch (error) {
      console.error("Fetch applications error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to fetch seller applications",
      });
    }
  }
);

// Approve seller application
adminRouter.patch(
  "/seller-applications/:id/approve",
  requireAuth,
  requireRole("admin"),
  async (req, res) => {
    const id = req.params.id;

    if (typeof id !== "string" || !ObjectId.isValid(id)) {
      res.status(400).json({ success: false, message: "Invalid application ID" });
      return;
    }

    const database = getDatabase();
    const applications = database.collection("sellerApplications");
    const users = database.collection("user");
    const applicationId = new ObjectId(id);
    const reviewSession = client.startSession();

    try {
      await reviewSession.withTransaction(async () => {
        const application = await applications.findOne(
          { _id: applicationId },
          { session: reviewSession }
        );

        if (!application) {
          throw new Error("APPLICATION_NOT_FOUND");
        }

        if (application.status !== "pending") {
          throw new Error("APPLICATION_ALREADY_REVIEWED");
        }

        if (
          typeof application.userId !== "string" ||
          !ObjectId.isValid(application.userId)
        ) {
          throw new Error("INVALID_APPLICANT_USER_ID");
        }

        const userObjectId = new ObjectId(application.userId);

        const applicationUpdate = await applications.updateOne(
          { _id: applicationId, status: "pending" },
          {
            $set: {
              status: "approved",
              reviewedBy: res.locals.currentUser.id,
              reviewedAt: new Date(),
            },
          },
          { session: reviewSession }
        );

        if (applicationUpdate.matchedCount !== 1) {
          throw new Error("APPLICATION_ALREADY_REVIEWED");
        }

        const userUpdate = await users.updateOne(
          {
            _id: userObjectId,
            $or: [
              { role: { $in: ["buyer", "user"] } },
              { role: "seller", sellerStatus: "pending" },
            ],
          },
          {
            $set: {
              role: "seller",
              sellerStatus: "approved",
              updatedAt: new Date(),
            },
          },
          { session: reviewSession }
        );

        if (userUpdate.matchedCount !== 1) {
          const applicant = await users.findOne(
            { _id: userObjectId },
            { session: reviewSession }
          );

          if (!applicant) {
            throw new Error("APPLICANT_NOT_FOUND");
          }

          throw new Error("APPLICANT_NOT_ELIGIBLE");
        }
      });

      res.status(200).json({
        success: true,
        message: "Seller application approved successfully",
      });
    } catch (error) {
      const errorCode = error instanceof Error ? error.message : "";

      if (errorCode === "APPLICATION_NOT_FOUND") {
        res.status(404).json({ success: false, message: "Seller application not found" });
        return;
      }

      if (errorCode === "APPLICATION_ALREADY_REVIEWED") {
        res.status(409).json({ success: false, message: "This application has already been reviewed" });
        return;
      }

      if (errorCode === "INVALID_APPLICANT_USER_ID") {
        res.status(400).json({ success: false, message: "Invalid applicant user ID" });
        return;
      }

      if (errorCode === "APPLICANT_NOT_FOUND") {
        res.status(404).json({ success: false, message: "Applicant user not found" });
        return;
      }

      if (errorCode === "APPLICANT_NOT_ELIGIBLE") {
        res.status(409).json({ success: false, message: "Applicant is not eligible for seller approval" });
        return;
      }

      console.error("Approve seller application error:", error);
      res.status(500).json({ success: false, message: "Failed to approve seller application" });
    } finally {
      await reviewSession.endSession();
    }
  }
);

// Reject seller application
adminRouter.patch(
  "/seller-applications/:id/reject",
  requireAuth,
  requireRole("admin"),
  async (req, res) => {
    const id = req.params.id;

    if (typeof id !== "string" || !ObjectId.isValid(id)) {
      res.status(400).json({ success: false, message: "Invalid application ID" });
      return;
    }

    const database = getDatabase();
    const applications = database.collection("sellerApplications");
    const users = database.collection("user");
    const applicationId = new ObjectId(id);
    const reviewSession = client.startSession();

    try {
      await reviewSession.withTransaction(async () => {
        const application = await applications.findOne(
          { _id: applicationId },
          { session: reviewSession }
        );

        if (!application) {
          throw new Error("APPLICATION_NOT_FOUND");
        }

        if (application.status !== "pending") {
          throw new Error("APPLICATION_ALREADY_REVIEWED");
        }

        if (
          typeof application.userId !== "string" ||
          !ObjectId.isValid(application.userId)
        ) {
          throw new Error("INVALID_APPLICANT_USER_ID");
        }

        const userObjectId = new ObjectId(application.userId);

        const applicationUpdate = await applications.updateOne(
          { _id: applicationId, status: "pending" },
          {
            $set: {
              status: "rejected",
              reviewedBy: res.locals.currentUser.id,
              reviewedAt: new Date(),
            },
          },
          { session: reviewSession }
        );

        if (applicationUpdate.matchedCount !== 1) {
          throw new Error("APPLICATION_ALREADY_REVIEWED");
        }

        const pendingSellerUpdate = await users.updateOne(
          {
            _id: userObjectId,
            role: "seller",
            sellerStatus: "pending",
          },
          {
            $set: {
              role: "user",
              sellerStatus: "rejected",
              updatedAt: new Date(),
            },
          },
          { session: reviewSession }
        );

        if (pendingSellerUpdate.matchedCount === 0) {
          const existingBuyerUpdate = await users.updateOne(
            {
              _id: userObjectId,
              role: { $in: ["buyer", "user"] },
            },
            {
              $set: {
                sellerStatus: "rejected",
                updatedAt: new Date(),
              },
            },
            { session: reviewSession }
          );

          if (existingBuyerUpdate.matchedCount === 0) {
            const applicant = await users.findOne(
              { _id: userObjectId },
              { session: reviewSession }
            );

            if (!applicant) {
              throw new Error("APPLICANT_NOT_FOUND");
            }

            throw new Error("APPLICANT_NOT_ELIGIBLE");
          }
        }
      });

      res.status(200).json({
        success: true,
        message: "Seller application rejected successfully",
      });
    } catch (error) {
      const errorCode = error instanceof Error ? error.message : "";

      if (errorCode === "APPLICATION_NOT_FOUND") {
        res.status(404).json({ success: false, message: "Seller application not found" });
        return;
      }

      if (errorCode === "APPLICATION_ALREADY_REVIEWED") {
        res.status(409).json({ success: false, message: "This application has already been reviewed" });
        return;
      }

      if (errorCode === "INVALID_APPLICANT_USER_ID") {
        res.status(400).json({ success: false, message: "Invalid applicant user ID" });
        return;
      }

      if (errorCode === "APPLICANT_NOT_FOUND") {
        res.status(404).json({ success: false, message: "Applicant user not found" });
        return;
      }

      if (errorCode === "APPLICANT_NOT_ELIGIBLE") {
        res.status(409).json({ success: false, message: "Applicant is not eligible for seller rejection" });
        return;
      }

      console.error("Reject seller application error:", error);
      res.status(500).json({ success: false, message: "Failed to reject seller application" });
    } finally {
      await reviewSession.endSession();
    }
  }
);
// Admin profile validation
const updateAdminProfileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  image: z.string().url().nullable().optional(),
}).strict().refine((data) => Object.keys(data).length > 0, {
  message: "At least one profile field is required",
});

// Get logged-in admin profile
adminRouter.get(
  "/profile",
  requireAuth,
  requireRole("admin"),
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

      const profile = await getDatabase().collection("user").findOne(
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

      if (!profile) {
        res.status(404).json({
          success: false,
          message: "Admin profile not found",
        });
        return;
      }

      res.status(200).json({
        success: true,
        message: "Admin profile retrieved successfully",
        data: profile,
      });
    } catch (error) {
      console.error("Get admin profile error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to retrieve admin profile",
      });
    }
  }
);

// Update logged-in admin profile
adminRouter.patch(
  "/profile",
  requireAuth,
  requireRole("admin"),
  async (req, res) => {
    try {
      const validation = updateAdminProfileSchema.safeParse(req.body);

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
          message: "Admin profile not found",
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
        message: "Admin profile updated successfully",
        data: updatedProfile,
      });
    } catch (error) {
      console.error("Update admin profile error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to update admin profile",
      });
    }
  }
);

// Verify current admin
adminRouter.get(
  "/me",
  requireAuth,
  requireRole("admin"),
  async (_req, res) => {
    res.status(200).json({
      success: true,
      data: {
        id: res.locals.currentUser.id,
        email: res.locals.currentUser.email,
        role: res.locals.currentUser.role,
      },
    });
  }
);

// Escape regex input to prevent regex injection
const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// List users for admin management
adminRouter.get(
  "/users",
  requireAuth,
  requireRole("admin"),
  async (req, res) => {
    try {
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
      const search = typeof req.query.search === "string"
        ? req.query.search.trim().slice(0, 100)
        : "";

      const database = getDatabase();
      const usersCollection = database.collection("user");

      const filter = search
        ? {
            email: {
              $regex: escapeRegex(search),
              $options: "i",
            },
          }
        : {};

      const [users, total] = await Promise.all([
        usersCollection
          .find(filter, {
            projection: {
              name: 1,
              email: 1,
              image: 1,
              role: 1,
              accountType: 1,
              sellerStatus: 1,
              banned: 1,
              banReason: 1,
              banExpires: 1,
              createdAt: 1,
            },
          })
          .sort({ createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .toArray(),
        usersCollection.countDocuments(filter),
      ]);

      res.status(200).json({
        success: true,
        data: users.map((user) => ({
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          image: user.image ?? null,
          role: user.role ?? "user",
          accountType: user.accountType ?? "buyer",
          sellerStatus: user.sellerStatus ?? "none",
          banned: user.banned ?? false,
          banReason: user.banReason ?? null,
          banExpires: user.banExpires ?? null,
          createdAt: user.createdAt,
        })),
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      });
    } catch (error) {
      console.error("Admin user list error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to fetch users",
      });
    }
  }
);

// Validate admin ban request
const adminBanSchema = z.object({
  userId: z.string().min(1),
  reason: z.string().trim().min(3).max(500),
  durationSeconds: z.number().int().positive().max(31536000).optional(),
});

// Ban user and revoke all active sessions
adminRouter.post(
  "/users/ban",
  requireAuth,
  requireRole("admin"),
  async (req, res) => {
    try {
      const parsed = adminBanSchema.safeParse(req.body);

      if (!parsed.success) {
        res.status(400).json({
          success: false,
          message: "Invalid ban information",
          errors: parsed.error.flatten(),
        });
        return;
      }

      const { userId, reason, durationSeconds } = parsed.data;

      if (userId === res.locals.currentUser.id) {
        res.status(400).json({
          success: false,
          message: "You cannot ban your own account",
        });
        return;
      }

      if (!ObjectId.isValid(userId)) {
        res.status(400).json({
          success: false,
          message: "Invalid user ID",
        });
        return;
      }

      const database = getDatabase();
      const objectId = new ObjectId(userId);
      const usersCollection = database.collection("user");

      const target = await usersCollection.findOne(
        { _id: objectId },
        { projection: { role: 1 } }
      );

      if (!target) {
        res.status(404).json({
          success: false,
          message: "User not found",
        });
        return;
      }

      if (target.role === "admin") {
        res.status(403).json({
          success: false,
          message: "Admin accounts cannot be banned",
        });
        return;
      }

      const now = new Date();
      const banExpires = durationSeconds
        ? new Date(now.getTime() + durationSeconds * 1000)
        : null;

      const result = await usersCollection.updateOne(
        { _id: objectId, role: { $ne: "admin" } },
        {
          $set: {
            banned: true,
            banReason: reason,
            banExpires,
            updatedAt: now,
          },
        }
      );

      if (result.matchedCount === 0) {
        res.status(403).json({
          success: false,
          message: "User cannot be banned",
        });
        return;
      }

      // Better Auth Mongo adapter stores session.userId as ObjectId.
      await database.collection("session").deleteMany({
        userId: objectId,
      });

      res.status(200).json({
        success: true,
        message: "User banned successfully",
        data: {
          id: userId,
          email: target.email,
          banned: true,
          banReason: reason,
          banExpires,
        },
      });
    } catch (error) {
      console.error("Admin ban user error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to ban user",
      });
    }
  }
);

// Unban user
adminRouter.post(
  "/users/unban",
  requireAuth,
  requireRole("admin"),
  async (req, res) => {
    try {
      const parsed = z.object({
        userId: z.string().min(1),
      }).safeParse(req.body);

      if (!parsed.success || !ObjectId.isValid(parsed.data?.userId ?? "")) {
        res.status(400).json({
          success: false,
          message: "Invalid user ID",
        });
        return;
      }

      const userId = parsed.data.userId;
      const objectId = new ObjectId(userId);
      const usersCollection = getDatabase().collection("user");

      const target = await usersCollection.findOne(
        { _id: objectId },
        { projection: { _id: 1, email: 1, banned: 1 } }
      );

      if (!target) {
        res.status(404).json({
          success: false,
          message: "User not found",
        });
        return;
      }

      if (target.banned !== true) {
        res.status(400).json({
          success: false,
          message: "User is not banned",
        });
        return;
      }

      const result = await usersCollection.updateOne(
        { _id: objectId, banned: true },
        {
          $set: {
            banned: false,
            banExpires: null,
            banReason: null,
            updatedAt: new Date(),
          },
        }
      );

      if (result.matchedCount === 0) {
        res.status(409).json({
          success: false,
          message: "User ban status has changed. Please refresh.",
        });
        return;
      }

      res.status(200).json({
        success: true,
        message: "User unbanned successfully",
        data: {
          id: userId,
          email: target.email,
          banned: false,
        },
      });
    } catch (error) {
      console.error("Admin unban user error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to unban user",
      });
    }
  }
);
export default adminRouter;
