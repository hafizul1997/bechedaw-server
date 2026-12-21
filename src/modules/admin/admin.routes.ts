
import { Router } from "express";
import { ObjectId } from "mongodb";

import { requireAuth } from "../../middleware/requireAuth.js";
import { requireRole } from "../../middleware/requireRole.js";
import { getDatabase } from "../../config/database.js";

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
    try {
      const id = req.params.id;

      if (typeof id !== "string" || !ObjectId.isValid(id)) {
        res.status(400).json({
          success: false,
          message: "Invalid application ID",
        });
        return;
      }

      const database = getDatabase();
      const applications = database.collection("sellerApplications");

      const application = await applications.findOne({
        _id: new ObjectId(id),
      });

      if (!application) {
        res.status(404).json({
          success: false,
          message: "Seller application not found",
        });
        return;
      }

      if (application.status !== "pending") {
        res.status(409).json({
          success: false,
          message: "This application has already been reviewed",
        });
        return;
      }

      const userId = application.userId;

      if (
        typeof userId !== "string" ||
        !ObjectId.isValid(userId)
      ) {
        res.status(400).json({
          success: false,
          message: "Invalid applicant user ID",
        });
        return;
      }

      // Confirm the applicant exists before approving
      const userUpdate = await database.collection("user").updateOne(
        { _id: new ObjectId(userId) },
        {
          $set: {
            role: "seller",
            sellerStatus: "approved",
          },
        }
      );

      if (userUpdate.matchedCount === 0) {
        res.status(404).json({
          success: false,
          message: "Applicant user not found",
        });
        return;
      }

      // Update application only if it is still pending
      const updateApplication = await applications.updateOne(
        {
          _id: new ObjectId(id),
          status: "pending",
        },
        {
          $set: {
            status: "approved",
            reviewedBy: res.locals.currentUser.id,
            reviewedAt: new Date(),
          },
        }
      );

      if (updateApplication.modifiedCount === 0) {
        // Restore the applicant's previous buyer role
        await database.collection("user").updateOne(
          {
            _id: new ObjectId(userId),
            role: "seller",
            sellerStatus: "approved",
          },
                  {
            $set: {
              role: "user",
              sellerStatus: "none",
            },
          }
        );

        res.status(409).json({
          success: false,
          message: "This application has already been reviewed",
        });
        return;
      }

      res.status(200).json({
        success: true,
        message: "Seller application approved successfully",
      });
    } catch (error) {
      console.error("Approve application error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to approve seller application",
      });
    }
  }
);

// Reject seller application
adminRouter.patch(
  "/seller-applications/:id/reject",
  requireAuth,
  requireRole("admin"),
  async (req, res) => {
    try {
      const id = req.params.id;

      if (typeof id !== "string" || !ObjectId.isValid(id)) {
        res.status(400).json({
          success: false,
          message: "Invalid application ID",
        });
        return;
      }

      const result = await getDatabase()
        .collection("sellerApplications")
        .updateOne(
          {
            _id: new ObjectId(id),
            status: "pending",
          },
          {
            $set: {
              status: "rejected",
              reviewedBy: res.locals.currentUser.id,
              reviewedAt: new Date(),
            },
          }
        );

      if (result.matchedCount === 0) {
        res.status(404).json({
          success: false,
          message: "Pending seller application not found",
        });
        return;
      }

      res.status(200).json({
        success: true,
        message: "Seller application rejected successfully",
      });
    } catch (error) {
      console.error("Reject application error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to reject seller application",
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
export default adminRouter;
