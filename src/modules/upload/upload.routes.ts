
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { randomUUID } from "node:crypto";
import multer from "multer";
import { fileTypeFromBuffer } from "file-type";
import { rateLimit } from "express-rate-limit";

import { requireAuth } from "../../middleware/requireAuth.js";
import { requireRole } from "../../middleware/requireRole.js";
import { getCloudinary } from "../../config/cloudinary.js";

const uploadRouter = Router();

const MAX_FILE_SIZE = 5 * 1024 * 1024;

const allowedMimeTypes = [
  "image/jpeg",
  "image/png",
  "image/webp",
];

const uploadLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many upload requests. Please try again later.",
  },
});

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 1,
    fields: 1,
    parts: 2,
  },
});

function handleImageUpload(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  imageUpload.single("file")(req, res, (error: unknown) => {
    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        res.status(413).json({
          success: false,
          message: "Image size must not exceed 5 MB.",
        });
        return;
      }

      res.status(400).json({
        success: false,
        message: "Invalid image upload request.",
      });
      return;
    }

    if (error) {
      next(error);
      return;
    }

    next();
  });
}

uploadRouter.post(
  "/",
  requireAuth,
  uploadLimiter,
  requireRole("buyer", "user", "seller", "admin"),
  handleImageUpload,
  async (req: Request, res: Response) => {
    try {
      const currentUser = res.locals.currentUser as {
        id: string;
        role: "buyer" | "user" | "seller" | "admin";
      };

      const purpose = req.body?.purpose;

      if (purpose !== "profile" && purpose !== "product") {
        res.status(400).json({
          success: false,
          message: "Invalid upload purpose.",
        });
        return;
      }

      if (
        purpose === "product" &&
        currentUser.role !== "seller" &&
        currentUser.role !== "admin"
      ) {
        res.status(403).json({
          success: false,
          message: "Only sellers and admins can upload product images.",
        });
        return;
      }

      const file = req.file;

      if (!file) {
        res.status(400).json({
          success: false,
          message: "Please select an image.",
        });
        return;
      }

      if (!allowedMimeTypes.includes(file.mimetype)) {
        res.status(400).json({
          success: false,
          message: "Only JPG, PNG and WebP images are allowed.",
        });
        return;
      }

      const detectedType = await fileTypeFromBuffer(file.buffer);

      if (
        !detectedType ||
        !allowedMimeTypes.includes(detectedType.mime) ||
        detectedType.mime !== file.mimetype
      ) {
        res.status(400).json({
          success: false,
          message: "Invalid image file. Only JPG, PNG and WebP are allowed.",
        });
        return;
      }

      const { client } = getCloudinary();

      const folder =
        purpose === "profile"
          ? `bechedaw/profiles/${currentUser.id}`
          : `bechedaw/products/${currentUser.id}`;

      const publicId = randomUUID();

      const result = await new Promise<{
        secure_url: string;
        public_id: string;
      }>((resolve, reject) => {
        const stream = client.uploader.upload_stream(
          {
            folder,
            public_id: publicId,
            resource_type: "image",
            allowed_formats: ["jpg", "jpeg", "png", "webp"],
            overwrite: false,
            unique_filename: false,
          },
          (error, uploadResult) => {
            if (error) {
              reject(error);
              return;
            }

            if (!uploadResult?.secure_url || !uploadResult.public_id) {
              reject(
                new Error("Cloudinary did not return a valid upload result."),
              );
              return;
            }

            resolve({
              secure_url: uploadResult.secure_url,
              public_id: uploadResult.public_id,
            });
          },
        );

        stream.end(file.buffer);
      });

      res.status(200).json({
        success: true,
        message: "Image uploaded successfully.",
        data: {
          secureUrl: result.secure_url,
          publicId: result.public_id,
        },
      });
    } catch (error) {
      console.error("Image upload failed:", error);

      res.status(500).json({
        success: false,
        message: "Image upload failed. Please try again.",
      });
    }
  },
);

export default uploadRouter;
