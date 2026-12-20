
import { Router } from "express";
import { z } from "zod";

import { requireAuth } from "../../middleware/requireAuth.js";
import { requireRole } from "../../middleware/requireRole.js";
import {
  createOrder,
  getBuyerOrders,
  getSellerSales,
  shipOrder,
   markOrderDelivered,

} from "./order.service.js";
import { cancelBuyerPendingOrder } from "../payment/payment.service.js";
const orderRouter = Router();

const createOrderSchema = z.object({
  listingId: z.string().regex(/^[0-9a-fA-F]{24}$/),
  shippingDetails: z.object({
    recipientName: z.string().trim().min(2).max(100),
    phone: z.string().trim().min(7).max(20),
    address: z.string().trim().min(5).max(300),
    city: z.string().trim().min(2).max(100),
    postalCode: z.string().trim().max(20).optional(),
  }).strict(),
}).strict();

// Create a new order
orderRouter.post(
  "/",
  requireAuth,
  requireRole("buyer"),
  async (req, res) => {
    try {
      const validation = createOrderSchema.safeParse(req.body);

      if (!validation.success) {
        res.status(400).json({
          success: false,
          message: "Invalid order information",
          errors: validation.error.flatten(),
        });
        return;
      }

      const buyerId = res.locals.currentUser.id;

      const order = await createOrder({
        ...validation.data,
        buyerId,
      });

      res.status(201).json({
        success: true,
        message: "Order created successfully. Payment is pending.",
        data: order,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Order creation failed";

      if (
        message === "Invalid listing or buyer ID" ||
        message === "Listing not found or unavailable" ||
        message === "You cannot order your own listing" ||
        message === "Buyer account not found"
      ) {
        res.status(400).json({
          success: false,
          message,
        });
        return;
      }

      console.error("Create order error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to create order",
      });
    }
  }
);
// Get logged-in buyer's orders
orderRouter.get(
  "/my-orders",
  requireAuth,
  requireRole("buyer"),
  async (_req, res) => {
    try {
      const buyerId = res.locals.currentUser.id;

      const orders = await getBuyerOrders(buyerId);

      res.status(200).json({
        success: true,
        message: "Buyer orders retrieved successfully",
        data: orders,
      });
    } catch (error) {
      console.error("Get buyer orders error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to retrieve buyer orders",
      });
    }
  }
);
// Get logged-in seller's sales
orderRouter.get(
  "/my-sales",
  requireAuth,
  requireRole("seller"),
  async (_req, res) => {
    try {
      const sellerId = res.locals.currentUser.id;

      const sales = await getSellerSales(sellerId);

      res.status(200).json({
        success: true,
        message: "Seller sales retrieved successfully",
        data: sales,
      });
    } catch (error) {
      console.error("Get seller sales error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to retrieve seller sales",
      });
    }
  }
);
// Seller ships an order
orderRouter.patch(
  "/:id/ship",
  requireAuth,
  requireRole("seller"),
  async (req, res) => {
    try {
     const orderId = Array.isArray(req.params.id)
  ? req.params.id[0]
  : req.params.id;

if (!orderId) {
  res.status(400).json({
    success: false,
    message: "Invalid order ID",
  });
  return;
}
      const sellerId = res.locals.currentUser.id;

      const order = await shipOrder(orderId, sellerId);

      res.status(200).json({
        success: true,
        message: "Order marked as shipped successfully",
        data: order,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Shipment failed";

      if (
        message === "Invalid order or seller ID" ||
        message === "Order not found or cannot be shipped"
      ) {
        res.status(400).json({
          success: false,
          message,
        });
        return;
      }

      console.error("Ship order error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to ship order",
      });
    }
  }
);
// Buyer marks an order as delivered
orderRouter.patch(
  "/:id/delivered",
  requireAuth,
  requireRole("buyer"),
  async (req, res) => {
    try {
      const orderId = Array.isArray(req.params.id)
        ? req.params.id[0]
        : req.params.id;

      if (!orderId) {
        res.status(400).json({
          success: false,
          message: "Invalid order ID",
        });
        return;
      }

      const buyerId = res.locals.currentUser.id;

      const order = await markOrderDelivered(orderId, buyerId);

      res.status(200).json({
        success: true,
        message: "Order marked as delivered successfully",
        data: order,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Delivery update failed";

      if (
        message === "Invalid order or buyer ID" ||
        message === "Order not found or cannot be marked as delivered"
      ) {
        res.status(400).json({
          success: false,
          message,
        });
        return;
      }

      console.error("Mark delivered error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to update delivery status",
      });
    }
  }
);
// Buyer cancels an unpaid pending order
orderRouter.patch(
  "/:id/cancel",
  requireAuth,
  requireRole("buyer"),
  async (req, res) => {
    try {
      const orderId = Array.isArray(req.params.id)
        ? req.params.id[0]
        : req.params.id;

      if (!orderId) {
        res.status(400).json({
          success: false,
          message: "Invalid order ID",
        });
        return;
      }

      const buyerId = res.locals.currentUser.id;

      const result = await cancelBuyerPendingOrder(orderId, buyerId);

      res.status(200).json({
        success: true,
        message: "Order cancelled successfully",
        data: result,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Order cancellation failed";

      if (
        message === "Invalid order or buyer ID" ||
        message === "Order not found" ||
        message === "Paid orders cannot be cancelled" ||
        message === "Order cannot be cancelled" ||
        message === "Checkout payment is still processing" ||
        message === "Payment completed; paid orders cannot be cancelled" ||
        message === "Could not release listing reservation" ||
        message === "Could not cancel order"
      ) {
        res.status(400).json({
          success: false,
          message,
        });
        return;
      }

      console.error("Cancel buyer order error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to cancel order",
      });
    }
  }
);
export default orderRouter;
