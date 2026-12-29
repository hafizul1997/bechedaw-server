
import express, { Router } from "express";
import Stripe from "stripe";

import { requireAuth } from "../../middleware/requireAuth.js";
import { requireRole } from "../../middleware/requireRole.js";
import { getStripe } from "../../config/stripe.js";

import {
  createCheckoutSession,
  completeCheckoutPayment,
  expireCheckoutPayment,
  getBuyerPaymentHistory,
  getSellerPaymentHistory,
  getAdminPaymentHistory,
  getAdminRevenueSummary,
  refundOrderPayment,
} from "./payment.service.js";

const paymentRouter = Router();

function parseOptionalNumberQuery(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.trim() === "") {
    return Number.NaN;
  }
  return Number(value);
}

function parseOptionalStringQuery(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  return typeof value === "string" ? value : "";
}

// Buyer creates a Stripe Checkout Session
paymentRouter.post(
  "/checkout/:orderId",
  requireAuth,
  requireRole("buyer"),
  async (req, res) => {
    try {
      const orderId = Array.isArray(req.params.orderId)
        ? req.params.orderId[0]
        : req.params.orderId;

      if (!orderId) {
        res.status(400).json({
          success: false,
          message: "Invalid order ID",
        });
        return;
      }

      const buyerId = res.locals.currentUser.id;
      const session = await createCheckoutSession(orderId, buyerId);

      res.status(200).json({
        success: true,
        message: "Stripe checkout session created",
        data: session,
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Payment initialization failed";

      if (
        message === "Invalid order or buyer ID" ||
        message === "Order not found" ||
        message === "Order is already paid" ||
        message === "Order is not eligible for payment" ||
        message === "Invalid order amount"
      ) {
        res.status(400).json({ success: false, message });
        return;
      }

      console.error("Create checkout session error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to create checkout session",
      });
    }
  }
);

// Recover an existing successful Stripe payment
paymentRouter.post(
  "/recover",
  requireAuth,
  requireRole("buyer"),
  async (req, res) => {
    try {
      const sessionId = req.body?.sessionId;

      if (
        typeof sessionId !== "string" ||
        !sessionId.startsWith("cs_") ||
        sessionId.length < 10
      ) {
        res.status(400).json({
          success: false,
          message: "Invalid Stripe Checkout Session ID",
        });
        return;
      }

      const buyerId = res.locals.currentUser.id;

      // Retrieve the real session directly from Stripe.
      const session = await getStripe().checkout.sessions.retrieve(
        sessionId
      );

      // Ensure the session belongs to the authenticated buyer.
      if (session.metadata?.buyerId !== buyerId) {
        res.status(403).json({
          success: false,
          message: "This payment does not belong to your account",
        });
        return;
      }

      // Service verifies payment status, amount, currency and order.
      await completeCheckoutPayment(session);

      res.status(200).json({
        success: true,
        message: "Payment successfully verified and recovered",
        data: {
          sessionId: session.id,
          paymentStatus: "paid",
          orderStatus: "confirmed",
        },
      });
    } catch (error) {
      console.error("Payment recovery error:", error);

      res.status(500).json({
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Payment recovery failed",
      });
    }
  }
);

// Buyer payment history
paymentRouter.get(
  "/my-payments",
  requireAuth,
  requireRole("buyer"),
  async (req, res) => {
    try {
      const result = await getBuyerPaymentHistory(
        res.locals.currentUser.id,
        {
          page: parseOptionalNumberQuery(req.query.page),
          limit: parseOptionalNumberQuery(req.query.limit),
          status: parseOptionalStringQuery(req.query.status),
        }
      );

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      if (
        error instanceof Error &&
        (
          error.message === "Invalid payment history pagination" ||
          error.message === "Invalid payment status filter"
        )
      ) {
        res.status(400).json({
          success: false,
          message: error.message,
        });
        return;
      }
      console.error("Buyer payment history error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to fetch payment history",
      });
    }
  }
);

// Seller payment history
paymentRouter.get(
  "/my-sales",
  requireAuth,
  requireRole("seller"),
  async (req, res) => {
    try {
      const result = await getSellerPaymentHistory(
        res.locals.currentUser.id,
        {
          page: parseOptionalNumberQuery(req.query.page),
          limit: parseOptionalNumberQuery(req.query.limit),
          status: parseOptionalStringQuery(req.query.status),
        }
      );

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      if (
        error instanceof Error &&
        (
          error.message === "Invalid payment history pagination" ||
          error.message === "Invalid payment status filter"
        )
      ) {
        res.status(400).json({
          success: false,
          message: error.message,
        });
        return;
      }
      console.error("Seller payment history error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to fetch sales payment history",
      });
    }
  }
);

// Admin transaction history
paymentRouter.get(
  "/admin/transactions",
  requireAuth,
  requireRole("admin"),
  async (req, res) => {
    try {
      const result = await getAdminPaymentHistory({
        page: parseOptionalNumberQuery(req.query.page),
        limit: parseOptionalNumberQuery(req.query.limit),
        status: parseOptionalStringQuery(req.query.status),
      });

      const revenue = await getAdminRevenueSummary();

      res.status(200).json({
        success: true,
        data: {
          ...result,
          revenue,
        },
      });
    } catch (error) {
      if (
        error instanceof Error &&
        (
          error.message === "Invalid payment history pagination" ||
          error.message === "Invalid payment status filter"
        )
      ) {
        res.status(400).json({
          success: false,
          message: error.message,
        });
        return;
      }
      console.error("Admin transactions error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to fetch admin transactions",
      });
    }
  }
);

// Admin processes a full order refund
paymentRouter.post(
  "/admin/refund/:orderId",
  requireAuth,
  requireRole("admin"),
  async (req, res) => {
    try {
      const orderId = Array.isArray(req.params.orderId)
        ? req.params.orderId[0]
        : req.params.orderId;

      if (!orderId) {
        res.status(400).json({
          success: false,
          message: "Invalid order ID",
        });
        return;
      }

      const result = await refundOrderPayment(orderId);

      res.status(200).json({
        success: true,
        message: "Order payment refunded successfully",
        data: result,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Refund failed";

      if (
        message === "Invalid order ID" ||
        message === "Order not found" ||
        message === "Order has already been refunded" ||
        message === "Only paid orders can be refunded" ||
        message === "Successful Stripe payment not found" ||
        message === "Valid Stripe Payment Intent not found" ||
        message === "Stripe refund has not succeeded yet"
      ) {
        res.status(400).json({
          success: false,
          message,
        });
        return;
      }

      console.error("Admin refund error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to process refund",
      });
    }
  }
);

// Stripe Webhook
export const paymentWebhookRouter = Router();

paymentWebhookRouter.post(
  "/webhook",
  express.raw({ type: "application/json" }),
  async (req, res) => {
    const signature = req.headers["stripe-signature"];
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

    if (!signature || !webhookSecret) {
      res.status(400).json({
        success: false,
        message: "Missing Stripe webhook signature or configuration",
      });
      return;
    }

    let event: Stripe.Event;

    // Verify Stripe webhook signature
    try {
      event = getStripe().webhooks.constructEvent(
        req.body as Buffer,
        signature,
        webhookSecret
      );
    } catch (error) {
      console.error("Stripe signature verification failed:", error);

      res.status(400).json({
        success: false,
        message: "Invalid Stripe webhook signature",
      });
      return;
    }

    // Process verified Stripe events
    try {
      if (
        event.type === "checkout.session.completed" ||
        event.type === "checkout.session.async_payment_succeeded"
      ) {
        const session = event.data.object as Stripe.Checkout.Session;

        // Ignore Stripe CLI fixtures without Bechedaw order metadata.
        if (!session.metadata?.orderId && !session.metadata?.buyerId) {
          console.log(
            "Ignoring Stripe Checkout event without application metadata:",
            session.id
          );
        } else {
          await completeCheckoutPayment(session);
        }
      } else if (event.type === "checkout.session.expired") {
        const session = event.data.object as Stripe.Checkout.Session;

        await expireCheckoutPayment(session);
      }

      res.status(200).json({
        success: true,
        received: true,
      });
    } catch (error) {
      console.error("Stripe webhook processing failed:", error);

      res.status(500).json({
        success: false,
        message: "Webhook processing failed",
      });
    }
  }
);

export default paymentRouter;
