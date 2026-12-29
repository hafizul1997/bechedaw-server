
import { Router } from "express";
import { z } from "zod";
import { rateLimit } from "express-rate-limit";

import { requireAuth } from "../../middleware/requireAuth.js";
import { requireRole } from "../../middleware/requireRole.js";
import { generateListingDescription } from "./ai.service.js";
import { chatWithAssistant } from "./assistant.service.js";

const aiRouter = Router();

const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many AI requests. Please try again later.",
  },
});

const assistantLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many assistant requests. Please try again later.",
  },
});

const descriptionSchema = z.object({
  title: z.string().trim().min(3).max(150),
  categoryId: z.string().regex(/^[0-9a-fA-F]{24}$/),
  condition: z.enum(["new", "like-new", "used", "refurbished"]),
});

const assistantChatSchema = z.object({
  message: z.string().trim().min(2).max(1000),
});

// AI listing description for sellers
aiRouter.post(
  "/generate-description",
  requireAuth,
  requireRole("seller"),
  aiLimiter,
  async (req, res) => {
    try {
      const validation = descriptionSchema.safeParse(req.body);

      if (!validation.success) {
        res.status(400).json({
          success: false,
          message: "Invalid product information",
          errors: validation.error.flatten(),
        });
        return;
      }

      const description = await generateListingDescription(
        validation.data
      );

      res.status(200).json({
        success: true,
        message: "AI description generated successfully",
        data: {
          description,
        },
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "AI generation failed";

      if (
        message === "Invalid category ID" ||
        message === "Category not found or inactive"
      ) {
        res.status(400).json({
          success: false,
          message,
        });
        return;
      }

      console.error("AI description generation error:", error);

      res.status(502).json({
        success: false,
        message: "AI service is temporarily unavailable",
      });
    }
  }
);

// Public Bechedaw shopping assistant
aiRouter.post(
  "/assistant/chat",
  assistantLimiter,
  async (req, res) => {
    try {
      const validation = assistantChatSchema.safeParse(req.body);

      if (!validation.success) {
        res.status(400).json({
          success: false,
          message: "Please provide a valid message",
          errors: validation.error.flatten(),
        });
        return;
      }

      const result = await chatWithAssistant(
        validation.data.message
      );

      res.status(200).json({
        success: true,
        message: "Assistant response generated successfully",
        data: result,
      });
    } catch (error) {
      console.error("AI assistant chat error:", error);

      res.status(502).json({
        success: false,
        message: "AI assistant is temporarily unavailable",
      });
    }
  }
);

export default aiRouter;
