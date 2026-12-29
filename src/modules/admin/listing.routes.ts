import { Router } from "express";
import { ObjectId } from "mongodb";

import { requireAuth } from "../../middleware/requireAuth.js";
import { requireRole } from "../../middleware/requireRole.js";
import { client, getDatabase } from "../../config/database.js";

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
    const session = client.startSession();

    let outcome: "deleted" | "not-found" | "protected" | "has-orders" =
      "not-found";

    try {
      await session.withTransaction(async () => {
        outcome = "not-found";

        const listing = await database.collection("listings").findOne(
          { _id: listingId },
          { session }
        );

        if (!listing) {
          outcome = "not-found";
          return;
        }

        if (!["pending", "approved", "rejected"].includes(listing.status)) {
          outcome = "protected";
          return;
        }

        const existingOrder = await database.collection("orders").findOne(
          { listingId },
          { session }
        );

        if (existingOrder) {
          outcome = "has-orders";
          return;
        }

        const result = await database.collection("listings").deleteOne(
          {
            _id: listingId,
            status: { $in: ["pending", "approved", "rejected"] },
          },
          { session }
        );

        outcome = result.deletedCount === 1 ? "deleted" : "not-found";
      });

      if (outcome === "not-found") {
        res.status(404).json({
          success: false,
          message: "Listing not found",
        });
        return;
      }

      if (outcome === "protected") {
        res.status(409).json({
          success: false,
          message: "Reserved or sold listings cannot be deleted",
        });
        return;
      }

      if (outcome === "has-orders") {
        res.status(409).json({
          success: false,
          message: "Cannot delete a listing with existing orders",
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
    } finally {
      await session.endSession();
    }
  }
);
export default adminListingRouter;