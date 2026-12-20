
import { getDatabase } from "../../config/database.js";

interface SellerApplicationInput {
  userId: string;
  businessName: string;
  businessDescription: string;
  nidOrDocument: string;
}

export async function createSellerApplication(
  input: SellerApplicationInput
) {
  const database = getDatabase();

  const applications = database.collection("sellerApplications");

  const existingApplication = await applications.findOne({
    userId: input.userId,
    status: "pending",
  });

  if (existingApplication) {
    throw new Error("You already have a pending seller application");
  }

  const application = {
    userId: input.userId,
    businessName: input.businessName,
    businessDescription: input.businessDescription,
    nidOrDocument: input.nidOrDocument,
    status: "pending",
    reviewedBy: null,
    reviewedAt: null,
    createdAt: new Date(),
  };

  
try {
  const result = await applications.insertOne(application);

  return {
    _id: result.insertedId,
    ...application,
  };
} catch (error) {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  ) {
    throw new Error(
      "You already have a pending seller application"
    );
  }

  throw error;
}

}

export async function getSellerApplicationStatus(userId: string) {
  const database = getDatabase();

  const application = await database
    .collection("sellerApplications")
    .findOne(
      { userId },
      { sort: { createdAt: -1 } }
    );

  if (!application) {
    return null;
  }

  return application;
}

export async function getSellerStats(sellerId: string) {
  const { ObjectId } = await import("mongodb");

  if (!ObjectId.isValid(sellerId)) {
    throw new Error("Invalid seller ID");
  }

  const database = getDatabase();
  const sellerObjectId = new ObjectId(sellerId);

  const [listingStats, orderStats] = await Promise.all([
    database.collection("listings").aggregate([
      { $match: { sellerId: sellerObjectId } },
      {
        $group: {
          _id: null,
          totalListings: { $sum: 1 },
          pending: {
            $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] },
          },
          approved: {
            $sum: { $cond: [{ $eq: ["$status", "approved"] }, 1, 0] },
          },
          rejected: {
            $sum: { $cond: [{ $eq: ["$status", "rejected"] }, 1, 0] },
          },
          sold: {
            $sum: { $cond: [{ $eq: ["$status", "sold"] }, 1, 0] },
          },
        },
      },
    ]).toArray(),

    database.collection("orders").aggregate([
      { $match: { sellerId: sellerObjectId } },
      {
        $group: {
          _id: null,
          totalOrders: { $sum: 1 },
          paidOrders: {
            $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0] },
          },
          completedOrders: {
            $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] },
          },
          totalRevenue: {
            $sum: {
              $cond: [
                { $eq: ["$paymentStatus", "paid"] },
                "$amount",
                0,
              ],
            },
          },
        },
      },
    ]).toArray(),
  ]);

  return {
    listings: listingStats[0] ?? {
      totalListings: 0,
      pending: 0,
      approved: 0,
      rejected: 0,
      sold: 0,
    },
    orders: orderStats[0] ?? {
      totalOrders: 0,
      paidOrders: 0,
      completedOrders: 0,
      totalRevenue: 0,
    },
  };
}
