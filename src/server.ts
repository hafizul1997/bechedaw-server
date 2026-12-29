import { requireAuth } from "./middleware/requireAuth.js";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import dotenv from "dotenv";
import { toNodeHandler } from "better-auth/node";
import { connectDatabase } from "./config/database.js";
import { createAuth } from "./auth.js";
import { requireRole } from "./middleware/requireRole.js";
import sellerRouter from "./modules/seller/seller.routes.js";
import adminRouter from "./modules/admin/admin.routes.js";
import adminOrderRouter from "./modules/admin/order.routes.js";
import analyticsRouter from "./modules/admin/analytics.routes.js";
import listingRouter from "./modules/listing/listing.routes.js";
import categoryRouter from "./modules/category/category.routes.js";
import adminListingRouter from "./modules/admin/listing.routes.js";
import buyerRouter from "./modules/buyer/buyer.routes.js";
import orderRouter from "./modules/order/order.routes.js";
import paymentRouter from "./modules/payment/payment.routes.js";
import { paymentWebhookRouter } from "./modules/payment/payment.routes.js";
import aiRouter from "./modules/ai/ai.routes.js";
import reviewRouter from "./modules/review/review.routes.js";
import uploadRouter from "./modules/upload/upload.routes.js";
dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(helmet());

const allowedOrigins = [
  process.env.CLIENT_URL,
  "http://localhost:3000",
].filter((origin): origin is string => Boolean(origin));

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);

async function startServer(): Promise<void> {
  try {
    await connectDatabase();

    const auth = createAuth();
    app.locals.auth = auth;

// Better Auth must run before express.json()
app.all("/api/auth/*splat", toNodeHandler(auth));

// Stripe webhook must receive the original raw request body.
app.use("/api/payments", paymentWebhookRouter);

app.use(express.json());
// Other API routes
    app.use("/api/sellers", sellerRouter);
    app.use("/api/admin", adminRouter);
    app.use("/api/admin/orders", adminOrderRouter);
    app.use("/api/admin/analytics", analyticsRouter);
    app.use("/api/listings", listingRouter);
    app.use("/api/categories", categoryRouter);
    app.use("/api/admin/listings", adminListingRouter);
    app.use("/api/buyers", buyerRouter);
    app.use("/api/orders", orderRouter);
    //// Checkout API
    app.use("/api/payments", paymentRouter);
    app.use("/api/ai", aiRouter);
    app.use("/api/reviews", reviewRouter);
    app.use("/api/uploads", uploadRouter);
// Test route to verify server is running
    app.get("/api/health", (_req, res) => {
      res.status(200).json({
        success: true,
        message: "Bechedaw API is running",
      });
    });
    // Test route to verify JWT authentication
app.get("/api/protected-test", requireAuth, (_req, res) => {
  res.status(200).json({
    success: true,
    message: "JWT verified successfully",
    user: res.locals.auth,
  });
});
// Buyer only
app.get(
  "/api/buyer-test",
  requireAuth,
  requireRole("buyer"),
  (_req, res) => {
    res.json({
      success: true,
      message: "Buyer access granted",
      user: res.locals.currentUser,
    });
  }
);

// Seller only
app.get(
  "/api/seller-test",
  requireAuth,
  requireRole("seller"),
  (_req, res) => {
    res.json({
      success: true,
      message: "Seller access granted",
      user: res.locals.currentUser,
    });
  }
);

// Admin only
app.get(
  "/api/admin-test",
  requireAuth,
  requireRole("admin"),
  (_req, res) => {
    res.json({
      success: true,
      message: "Admin access granted",
      user: res.locals.currentUser,
    });
  }
);
    app.listen(PORT, () => {
      console.log(`Bechedaw server running on port ${PORT}`);
    });
  } catch (error) {
    console.error("Server startup failed:", error);
    process.exit(1);
  }
}

startServer();
