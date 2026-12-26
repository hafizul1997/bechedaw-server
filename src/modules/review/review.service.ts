
import { ObjectId, type Document } from "mongodb";
import { getDatabase } from "../../config/database.js";

export class ReviewServiceError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number
  ) {
    super(message);
    this.name = "ReviewServiceError";
  }
}

interface ReviewDocument extends Document {
  _id: ObjectId;
  orderId: string;
  listingId: string;
  sellerId: string;
  buyerId: string;
  rating: number;
  comment: string;
  createdAt: Date;
}

interface CreateReviewInput {
  orderId: string;
  buyerId: string;
  rating: number;
  comment: string;
}

export async function createReview(input: CreateReviewInput) {
  const { orderId, buyerId, rating } = input;
  const comment = input.comment.trim();

  if (!ObjectId.isValid(orderId)) {
    throw new ReviewServiceError("Invalid order ID", 400);
  }

  if (!ObjectId.isValid(buyerId)) {
    throw new ReviewServiceError("Invalid buyer ID", 401);
  }

  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new ReviewServiceError(
      "Rating must be an integer between 1 and 5",
      400
    );
  }

  if (comment.length < 2 || comment.length > 1000) {
    throw new ReviewServiceError(
      "Comment must be between 2 and 1000 characters",
      400
    );
  }

  const database = getDatabase();

  const order = await database.collection("orders").findOne({
    _id: new ObjectId(orderId),
  });

  if (!order) {
    throw new ReviewServiceError("Order not found", 404);
  }

  // Verify that the authenticated buyer owns this order.
  if (String(order.buyerId) !== buyerId) {
    throw new ReviewServiceError(
      "You can only review your own orders",
      403
    );
  }

  if (order.status !== "delivered") {
    throw new ReviewServiceError(
      "You can review only delivered orders",
      400
    );
  }

  if (order.paymentStatus !== "paid") {
    throw new ReviewServiceError(
      "Order payment must be completed before reviewing",
      400
    );
  }

  if (!order.listingId || !order.sellerId) {
    throw new ReviewServiceError(
      "Order is missing listing or seller information",
      400
    );
  }

  const review: ReviewDocument = {
    _id: new ObjectId(),
    orderId: String(order._id),
    listingId: String(order.listingId),
    sellerId: String(order.sellerId),
    buyerId,
    rating,
    comment,
    createdAt: new Date(),
  };

  try {
    await database.collection<ReviewDocument>("reviews").insertOne(review);
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === 11000
    ) {
      throw new ReviewServiceError(
        "You have already reviewed this order",
        409
      );
    }

    throw error;
  }

  // Do not expose buyerId in the response.
  return {
    _id: review._id,
    orderId: review.orderId,
    listingId: review.listingId,
    rating: review.rating,
    comment: review.comment,
    createdAt: review.createdAt,
  };
}

export async function getListingReviews(
  listingId: string,
  page = 1,
  limit = 10
) {
  if (!ObjectId.isValid(listingId)) {
    throw new ReviewServiceError("Invalid listing ID", 400);
  }

  const database = getDatabase();

  const reviewsCollection =
    database.collection<ReviewDocument>("reviews");

  const safePage = Math.max(1, Math.floor(page));
  const safeLimit = Math.min(50, Math.max(1, Math.floor(limit)));
  const skip = (safePage - 1) * safeLimit;

  const filter = { listingId };

  const [reviews, totalReviews, summary] = await Promise.all([
    reviewsCollection
      .find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(safeLimit)
      .toArray(),

    reviewsCollection.countDocuments(filter),

    reviewsCollection
      .aggregate<{
        averageRating: number;
        totalReviews: number;
      }>([
        { $match: filter },
        {
          $group: {
            _id: null,
            averageRating: { $avg: "$rating" },
            totalReviews: { $sum: 1 },
          },
        },
      ])
      .toArray(),
  ]);

  // Return only public review fields.
  const safeReviews = reviews.map((review) => ({
    _id: review._id,
    listingId: review.listingId,
    rating: review.rating,
    comment: review.comment,
    createdAt: review.createdAt,
  }));

  return {
    reviews: safeReviews,
    averageRating: Number(
      (summary[0]?.averageRating ?? 0).toFixed(1)
    ),
    totalReviews,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.ceil(totalReviews / safeLimit),
  };
}

// Return order IDs that the authenticated buyer has already reviewed.
export async function getBuyerReviewedOrderIds(buyerId: string) {
  if (!ObjectId.isValid(buyerId)) {
    throw new ReviewServiceError("Invalid buyer ID", 400);
  }

  const database = getDatabase();

  const reviews = await database
    .collection("reviews")
    .find(
      { buyerId },
      {
        projection: {
          _id: 0,
          orderId: 1,
        },
      }
    )
    .toArray();

  return reviews.map((review) => String(review.orderId));
}

// Return reviews belonging only to the authenticated seller.
export async function getSellerReviews(sellerId: string) {
  if (!ObjectId.isValid(sellerId)) {
    throw new ReviewServiceError("Invalid seller ID", 401);
  }

  const database = getDatabase();

  const reviews = await database
    .collection<ReviewDocument>("reviews")
    .find(
      { sellerId },
      {
        projection: {
          _id: 1,
          orderId: 1,
          listingId: 1,
          rating: 1,
          comment: 1,
          createdAt: 1,
        },
      }
    )
    .sort({ createdAt: -1 })
    .toArray();

  return reviews.map((review) => ({
    _id: String(review._id),
    orderId: String(review.orderId),
    listingId: String(review.listingId),
    rating: review.rating,
    comment: review.comment,
    createdAt: review.createdAt,
  }));
}
