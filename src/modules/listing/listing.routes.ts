
import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";

import { requireAuth } from "../../middleware/requireAuth.js";
import { requireRole } from "../../middleware/requireRole.js";
import { getDatabase } from "../../config/database.js";
import { createListing } from "./listing.service.js";

const listingRouter = Router();

const listingSchema = z.object({
  title: z.string().trim().min(3).max(150),
  description: z.string().trim().min(20).max(3000),
  images: z.array(z.string().url()).min(1).max(10),
  price: z.number().positive(),
  categoryId: z.string().regex(/^[0-9a-fA-F]{24}$/),
  condition: z.enum(["new", "like-new", "used", "refurbished"]),
  location: z.string().trim().min(2).max(150),
});

const searchSchema = z.object({
  q: z.string().trim().max(150).optional(),
  categoryId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
  condition: z.enum(["new", "like-new", "used", "refurbished"]).optional(),
  location: z.string().trim().max(150).optional(),
  minPrice: z.string().regex(/^\d+(\.\d+)?$/).optional(),
  maxPrice: z.string().regex(/^\d+(\.\d+)?$/).optional(),
  sort: z.enum(["newest", "price-low", "price-high", "popular"]).optional(),
  page: z.string().regex(/^\d+$/).optional(),
  limit: z.string().regex(/^\d+$/).optional(),
});

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Public: Browse, search, filter and paginate approved listings
listingRouter.get("/", async (req, res) => {
  try {
    const validation = searchSchema.safeParse(req.query);

    if (!validation.success) {
      res.status(400).json({
        success: false,
        message: "Invalid search parameters",
        errors: validation.error.flatten(),
      });
      return;
    }

    const {
      q,
      categoryId,
      condition,
      location,
      minPrice,
      maxPrice,
      sort = "newest",
      page = "1",
      limit = "10",
    } = validation.data;

    const pageNumber = Number(page);
    const limitNumber = Number(limit);

    const paginationOffset = (pageNumber - 1) * limitNumber;

    if (
      !Number.isSafeInteger(pageNumber) ||
      !Number.isSafeInteger(limitNumber) ||
      pageNumber < 1 ||
      limitNumber < 1 ||
      limitNumber > 50 ||
      !Number.isSafeInteger(paginationOffset)
    ) {
      res.status(400).json({
        success: false,
        message: "Page must be positive and limit must be between 1 and 50",
      });
      return;
    }

    const minimumPrice = minPrice === undefined ? undefined : Number(minPrice);
    const maximumPrice = maxPrice === undefined ? undefined : Number(maxPrice);

    if (
      (minimumPrice !== undefined && !Number.isFinite(minimumPrice)) ||
      (maximumPrice !== undefined && !Number.isFinite(maximumPrice)) ||
      (minimumPrice !== undefined &&
        maximumPrice !== undefined &&
        minimumPrice > maximumPrice)
    ) {
      res.status(400).json({
        success: false,
        message: "Invalid price range",
      });
      return;
    }

    const filter: Record<string, unknown> = {
      status: "approved",
    };

    if (q) {
      const searchPattern = new RegExp(escapeRegex(q), "i");
      filter.$or = [
        { title: searchPattern },
        { description: searchPattern },
      ];
    }

    if (categoryId) {
      filter.categoryId = new ObjectId(categoryId);
    }

    if (condition) {
      filter.condition = condition;
    }

    if (location) {
      filter.location = {
        $regex: escapeRegex(location),
        $options: "i",
      };
    }

    if (minimumPrice !== undefined || maximumPrice !== undefined) {
      const priceFilter: Record<string, number> = {};

      if (minimumPrice !== undefined) {
        priceFilter.$gte = minimumPrice;
      }

      if (maximumPrice !== undefined) {
        priceFilter.$lte = maximumPrice;
      }

      filter.price = priceFilter;
    }

    const sortOptions: Record<string, 1 | -1> = {
      "createdAt": -1,
    };

    if (sort === "price-low") {
      sortOptions.price = 1;
    } else if (sort === "price-high") {
      sortOptions.price = -1;
    } else if (sort === "popular") {
      sortOptions.views = -1;
    }

    const database = getDatabase();
    const listingsCollection = database.collection("listings");

    const [listings, total] = await Promise.all([
      listingsCollection
        .find(filter)
        .sort(sortOptions)
        .skip((pageNumber - 1) * limitNumber)
        .limit(limitNumber)
        .toArray(),

      listingsCollection.countDocuments(filter),
    ]);

    res.status(200).json({
      success: true,
      results: listings.length,
      pagination: {
        page: pageNumber,
        limit: limitNumber,
        total,
        totalPages: Math.ceil(total / limitNumber),
      },
      data: listings,
    });
  } catch (error) {
    console.error("Browse listings error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to retrieve listings",
    });
  }
});

// Public: Get one approved listing and increase its view count
listingRouter.get("/:id", async (req, res) => {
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
    const listings = database.collection("listings");

    const listingId = new ObjectId(id);

    const result = await listings.updateOne(
      {
         _id: listingId,
  status: { $in: ["approved", "sold"] },
      },
      {
        $inc: { views: 1 },
      }
    );

    if (result.matchedCount === 0) {
      res.status(404).json({
        success: false,
        message: "Approved listing not found",
      });
      return;
    }

   const listing = await listings.findOne({
  _id: listingId,
  status: { $in: ["approved", "sold"] },
});

    res.status(200).json({
      success: true,
      data: listing,
    });
  } catch (error) {
    console.error("Get listing details error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to retrieve listing details",
    });
  }
});

// Create listing - approved sellers only
listingRouter.post(
  "/",
  requireAuth,
  requireRole("seller"),
  async (req, res) => {
    try {
      const validation = listingSchema.safeParse(req.body);

      if (!validation.success) {
        res.status(400).json({
          success: false,
          message: "Invalid listing information",
          errors: validation.error.flatten(),
        });
        return;
      }

      const sellerId = res.locals.currentUser.id;

      const listing = await createListing({
        ...validation.data,
        sellerId,
      });

      res.status(201).json({
        success: true,
        message: "Listing submitted successfully and is awaiting admin approval",
        data: listing,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Listing creation failed";

      if (
        message === "Invalid category ID" ||
        message === "Category not found or inactive" ||
        message === "Invalid seller ID"
      ) {
        res.status(400).json({
          success: false,
          message,
        });
        return;
      }

      console.error("Create listing error:", error);

      res.status(500).json({
        success: false,
        message: "Failed to create listing",
      });
    }
  }
);

export default listingRouter;
