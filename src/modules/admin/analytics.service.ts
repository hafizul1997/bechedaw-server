
import { ObjectId } from "mongodb";
import { getDatabase } from "../../config/database.js";

export async function getAdminAnalytics() {
  const database = getDatabase();

  const users = database.collection("user");
  const listings = database.collection("listings");
  const orders = database.collection("orders");
  const payments = database.collection("payments");
  const applications = database.collection("sellerApplications");

  const now = new Date();
  const twelveMonthsAgo = new Date(
    now.getFullYear(),
    now.getMonth() - 11,
    1
  );

  const [
    totalUsers,
    totalSellers,
    totalListings,
    totalOrders,
    revenueStats,
    monthlyRevenue,
    monthlyOrders,
    listingStatus,
    popularCategories,
    sellerApplications,
    monthlySellerApprovals,
    topSellers,
  ] = await Promise.all([
    users.countDocuments(),

    users.countDocuments({
      role: "seller",
      sellerStatus: "approved",
    }),

    listings.countDocuments(),

    orders.countDocuments(),

    payments.aggregate([
      {
        $group: {
          _id: "$status",
          totalAmount: { $sum: "$amount" },
          count: { $sum: 1 },
        },
      },
    ]).toArray(),

    payments.aggregate([
      {
        $match: {
          status: "paid",
          createdAt: { $gte: twelveMonthsAgo },
        },
      },
      {
        $group: {
          _id: {
            year: { $year: "$createdAt" },
            month: { $month: "$createdAt" },
          },
          revenue: { $sum: "$amount" },
          transactions: { $sum: 1 },
        },
      },
      { $sort: { "_id.year": 1, "_id.month": 1 } },
      {
        $project: {
          _id: 0,
          year: "$_id.year",
          month: "$_id.month",
          revenue: 1,
          transactions: 1,
        },
      },
    ]).toArray(),

    orders.aggregate([
      {
        $match: {
          createdAt: { $gte: twelveMonthsAgo },
        },
      },
      {
        $group: {
          _id: {
            year: { $year: "$createdAt" },
            month: { $month: "$createdAt" },
          },
          orders: { $sum: 1 },
        },
      },
      { $sort: { "_id.year": 1, "_id.month": 1 } },
      {
        $project: {
          _id: 0,
          year: "$_id.year",
          month: "$_id.month",
          orders: 1,
        },
      },
    ]).toArray(),

    listings.aggregate([
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
        },
      },
      {
        $project: {
          _id: 0,
          status: "$_id",
          count: 1,
        },
      },
      { $sort: { count: -1 } },
    ]).toArray(),

    listings.aggregate([
      {
        $group: {
          _id: "$categoryId",
          listingCount: { $sum: 1 },
        },
      },
      {
        $lookup: {
          from: "categories",
          localField: "_id",
          foreignField: "_id",
          as: "category",
        },
      },
      { $unwind: { path: "$category", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: 0,
          categoryId: "$_id",
          name: { $ifNull: ["$category.name", "Unknown"] },
          listingCount: 1,
        },
      },
      { $sort: { listingCount: -1 } },
      { $limit: 10 },
    ]).toArray(),

    applications.aggregate([
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
        },
      },
      {
        $project: {
          _id: 0,
          status: "$_id",
          count: 1,
        },
      },
    ]).toArray(),

    // Monthly seller application approval and rejection trends
    applications.aggregate([
      {
        $match: {
          status: { $in: ["approved", "rejected"] },
          reviewedAt: { $gte: twelveMonthsAgo },
        },
      },
      {
        $group: {
          _id: {
            year: { $year: "$reviewedAt" },
            month: { $month: "$reviewedAt" },
          },
          approved: {
            $sum: {
              $cond: [{ $eq: ["$status", "approved"] }, 1, 0],
            },
          },
          rejected: {
            $sum: {
              $cond: [{ $eq: ["$status", "rejected"] }, 1, 0],
            },
          },
          totalReviewed: { $sum: 1 },
        },
      },
      { $sort: { "_id.year": 1, "_id.month": 1 } },
      {
        $project: {
          _id: 0,
          year: "$_id.year",
          month: "$_id.month",
          approved: 1,
          rejected: 1,
          totalReviewed: 1,
        },
      },
    ]).toArray(),

    orders.aggregate([
      {
        $match: {
          paymentStatus: "paid",
        },
      },
      {
        $group: {
          _id: "$sellerId",
          totalOrders: { $sum: 1 },
          totalRevenue: { $sum: "$amount" },
        },
      },
      {
        $lookup: {
          from: "user",
          let: { sellerId: "$_id" },
          pipeline: [
            {
              $match: {
                $expr: {
                  $eq: [
                    { $toObjectId: "$_id" },
                    "$$sellerId",
                  ],
                },
              },
            },
          ],
          as: "seller",
        },
      },
      {
        $project: {
          _id: 0,
          sellerId: "$_id",
          totalOrders: 1,
          totalRevenue: 1,
          sellerName: {
            $ifNull: [
              { $arrayElemAt: ["$seller.name", 0] },
              "Unknown seller",
            ],
          },
        },
      },
      { $sort: { totalRevenue: -1 } },
      { $limit: 10 },
    ]).toArray(),
  ]);

  const revenue = {
    paid: 0,
    refunded: 0,
    pending: 0,
    failed: 0,
  };

  for (const item of revenueStats) {
    if (item._id in revenue) {
      revenue[item._id as keyof typeof revenue] = item.totalAmount;
    }
  }

  return {
    overview: {
      totalUsers,
      totalSellers,
      totalListings,
      totalOrders,
    },
    revenue: {
      ...revenue,
      netRevenue: revenue.paid - revenue.refunded,
    },
    monthlyRevenue,
    monthlyOrders,
    listingStatus,
    popularCategories,
    sellerApplications,
    monthlySellerApprovals,
    topSellers,
    generatedAt: now,
  };
}
