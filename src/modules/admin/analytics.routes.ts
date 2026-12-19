
import { Router } from "express";

import { requireAuth } from "../../middleware/requireAuth.js";
import { requireRole } from "../../middleware/requireRole.js";
import { getAdminAnalytics } from "./analytics.service.js";

const analyticsRouter = Router();

analyticsRouter.get(
  "/",
  requireAuth,
  requireRole("admin"),
  async (_req, res) => {
    try {
      const analytics = await getAdminAnalytics();

      res.status(200).json({
        success: true,
        message: "Admin analytics retrieved successfully",
        data: analytics,
      });
    } catch (error) {
      console.error("Get admin analytics error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to retrieve admin analytics",
      });
    }
  }
);

export default analyticsRouter;
