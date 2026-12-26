
import { Router, type Request, type Response } from "express";
import { z } from "zod";

import { requireAuth } from "../../middleware/requireAuth.js";
import { requireRole } from "../../middleware/requireRole.js";

import {
  createReview,
  getListingReviews,
  getBuyerReviewedOrderIds,
  getSellerReviews,
  ReviewServiceError,
} from "./review.service.js";

const reviewRouter = Router();

const createReviewSchema = z.object({
  orderId: z.string().min(1, "Order ID is required"),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(2).max(1000),
});

const listingReviewsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(50).default(10),
});

// Submit a review for the buyer's own delivered and paid order.
reviewRouter.post(
  "/",
  requireAuth,
  requireRole("buyer"),
  async (req: Request, res: Response) => {
    const validation = createReviewSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid review information",
        errors: validation.error.flatten(),
      });
    }

    try {
      const buyerId = res.locals.currentUser.id;

      const review = await createReview({
        ...validation.data,
        buyerId,
      });

      return res.status(201).json({
        success: true,
        message: "Review submitted successfully",
        data: review,
      });
    } catch (error) {
      if (error instanceof ReviewServiceError) {
        return res.status(error.statusCode).json({
          success: false,
          message: error.message,
        });
      }

      console.error("Create review error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to submit review",
      });
    }
  }
);

// Get order IDs already reviewed by the authenticated buyer.
reviewRouter.get(
  "/my-reviewed-orders",
  requireAuth,
  requireRole("buyer"),
  async (_req: Request, res: Response) => {
    try {
      const buyerId = res.locals.currentUser.id;
      const orderIds = await getBuyerReviewedOrderIds(buyerId);

      return res.status(200).json({
        success: true,
        data: orderIds,
      });
    } catch (error) {
      if (error instanceof ReviewServiceError) {
        return res.status(error.statusCode).json({
          success: false,
          message: error.message,
        });
      }

      console.error("Get reviewed orders error:", error);
      return res.status(500).json({
        success: false,
        message: "Failed to retrieve reviewed orders",
      });
    }
  }
);
// Get reviews for the authenticated seller's own orders.
reviewRouter.get(
  "/my-seller-reviews",
  requireAuth,
  requireRole("seller"),
  async (_req: Request, res: Response) => {
    try {
      const sellerId = res.locals.currentUser.id;
      const reviews = await getSellerReviews(sellerId);

      return res.status(200).json({
        success: true,
        data: reviews,
      });
    } catch (error) {
      if (error instanceof ReviewServiceError) {
        return res.status(error.statusCode).json({
          success: false,
          message: error.message,
        });
      }

      console.error("Get seller reviews error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to retrieve seller reviews",
      });
    }
  }
);
// Public listing reviews and rating summary.
reviewRouter.get(
  "/listing/:listingId",
  async (req: Request, res: Response) => {
    const queryValidation = listingReviewsQuerySchema.safeParse(req.query);

    if (!queryValidation.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid pagination parameters",
        errors: queryValidation.error.flatten(),
      });
    }

    try {
     const listingId = req.params.listingId;

if (typeof listingId !== "string") {
  return res.status(400).json({
    success: false,
    message: "Invalid listing ID",
  });
}

const result = await getListingReviews(
  listingId,
  queryValidation.data.page,
  queryValidation.data.limit
);

      return res.status(200).json({
        success: true,
        message: "Listing reviews retrieved successfully",
        data: result,
      });
    } catch (error) {
      if (error instanceof ReviewServiceError) {
        return res.status(error.statusCode).json({
          success: false,
          message: error.message,
        });
      }

      console.error("Get listing reviews error:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to retrieve listing reviews",
      });
    }
  }
);

export default reviewRouter;


