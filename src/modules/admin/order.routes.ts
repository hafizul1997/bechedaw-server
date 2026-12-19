
import { Router } from "express";
import { requireAuth } from "../../middleware/requireAuth.js";
import { requireRole } from "../../middleware/requireRole.js";
import {
  getAdminOrders,
  getAdminOrderDetails,
} from "./order.service.js";

const adminOrderRouter = Router();

adminOrderRouter.use(requireAuth, requireRole("admin"));

// Get all orders with search and filters
adminOrderRouter.get("/", async (req, res) => {
  try {
    const result = await getAdminOrders({
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 10,
      search: typeof req.query.search === "string"
        ? req.query.search
        : undefined,
      status: typeof req.query.status === "string"
        ? req.query.status
        : undefined,
      paymentStatus: typeof req.query.paymentStatus === "string"
        ? req.query.paymentStatus
        : undefined,
      startDate: typeof req.query.startDate === "string"
        ? req.query.startDate
        : undefined,
      endDate: typeof req.query.endDate === "string"
        ? req.query.endDate
        : undefined,
    });

    res.status(200).json({
      success: true,
      message: "Admin orders retrieved successfully",
      data: result,
    });
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : "Failed to retrieve orders";

    if (
      message === "Invalid order status" ||
      message === "Invalid payment status" ||
      message === "Invalid start date" ||
      message === "Invalid end date"
    ) {
      res.status(400).json({ success: false, message });
      return;
    }

    console.error("Admin get orders error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to retrieve orders",
    });
  }
});

// Get one order's details
adminOrderRouter.get("/:id", async (req, res) => {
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

    const order = await getAdminOrderDetails(orderId);

    res.status(200).json({
      success: true,
      message: "Order details retrieved successfully",
      data: order,
    });
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : "Failed to retrieve order";

    if (message === "Invalid order ID") {
      res.status(400).json({ success: false, message });
      return;
    }

    if (message === "Order not found") {
      res.status(404).json({ success: false, message });
      return;
    }

    console.error("Admin order details error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to retrieve order details",
    });
  }
});

export default adminOrderRouter;
