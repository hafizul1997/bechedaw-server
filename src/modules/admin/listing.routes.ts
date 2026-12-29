import { Router } from "express";
import { ObjectId } from "mongodb";

import { requireAuth } from "../../middleware/requireAuth.js";
import { requireRole } from "../../middleware/requireRole.js";
import { getDatabase } from "../../config/database.js";

const adminListingRouter = Router();

// Get all pending listings
adminListingRouter.get(
  "/pending",
  requireAuth,
  requireRole("admin"),
  async (_req, res) => {
    try {
      const database = getDatabase();

      const listings = await database
        .collection("listings")
        .find({ status: "pending" })
        .sort({ createdAt: -1 })
        .toArray();

      res.status(200).json({
        success: true,
        results: listings.length,
        data: listings,
      });
    } catch (error) {
      console.error("Get pending listings error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to retrieve pending listings",
      });
    }
  }
);

// Approve a pending listing
adminListingRouter.patch(
  "/:id/approve",
  requireAuth,
  requireRole("admin"),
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

      const database = getDatabase();

      const result = await database.collection("listings").updateOne(
        {
          _id: new ObjectId(id),
          status: "pending",
        },
        {
          $set: {
            status: "approved",
            updatedAt: new Date(),
          },
        }
      );

      if (result.matchedCount === 0) {
        res.status(404).json({
          success: false,
          message: "Pending listing not found",
        });
        return;
      }

      res.status(200).json({
        success: true,
        message: "Listing approved successfully",
      });
    } catch (error) {
      console.error("Approve listing error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to approve listing",
      });
    }
  }
);

// Reject a pending listing
adminListingRouter.patch(
  "/:id/reject",
  requireAuth,
  requireRole("admin"),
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

      const database = getDatabase();

      const result = await database.collection("listings").updateOne(
        {
          _id: new ObjectId(id),
          status: "pending",
        },
        {
          $set: {
            status: "rejected",
            updatedAt: new Date(),
          },
        }
      );

      if (result.matchedCount === 0) {
        res.status(404).json({
          success: false,
          message: "Pending listing not found",
        });
        return;
      }

      res.status(200).json({
        success: true,
        message: "Listing rejected successfully",
      });
    } catch (error) {
      console.error("Reject listing error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to reject listing",
      });
    }
  }
);


// Delete a listing (Admin only)
adminListingRouter.delete(
  "/:id",
  requireAuth,
  requireRole("admin"),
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

      const database = getDatabase();
      const listingId = new ObjectId(id);

      const listing = await database.collection("listings").findOne({
        _id: listingId,
      });

      if (!listing) {
        res.status(404).json({
          success: false,
          message: "Listing not found",
        });
        return;
      }

      // Preserve order and payment history
      const existingOrder = await database.collection("orders").findOne({
        listingId,
      });

      if (existingOrder) {
        res.status(409).json({
          success: false,
          message: "Cannot delete a listing with existing orders",
        });
        return;
      }

      const result = await database.collection("listings").deleteOne({
        _id: listingId,
      });

      if (result.deletedCount === 0) {
        res.status(404).json({
          success: false,
          message: "Listing not found",
        });
        return;
      }

      res.status(200).json({
        success: true,
        message: "Listing deleted successfully",
      });
    } catch (error) {
      console.error("Admin delete listing error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to delete listing",
      });
    }
  }
);
export default adminListingRouter;