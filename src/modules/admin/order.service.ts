
import { ObjectId, type Document } from "mongodb";
import { getDatabase } from "../../config/database.js";

export interface AdminOrderFilters {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
  paymentStatus?: string;
  startDate?: string;
  endDate?: string;
}

const ORDER_STATUSES = [
  "pending",
  "confirmed",
  "shipped",
  "delivered",
  "cancelled",
  "refunded",
];

const PAYMENT_STATUSES = [
  "pending",
  "paid",
  "failed",
  "refunded",
];

export async function getAdminOrders(filters: AdminOrderFilters = {}) {
  const database = getDatabase();

  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(filters.limit) || 10));

  const match: Document = {};

  if (filters.status) {
    if (!ORDER_STATUSES.includes(filters.status)) {
      throw new Error("Invalid order status");
    }
    match.status = filters.status;
  }

  if (filters.paymentStatus) {
    if (!PAYMENT_STATUSES.includes(filters.paymentStatus)) {
      throw new Error("Invalid payment status");
    }
    match.paymentStatus = filters.paymentStatus;
  }

  if (filters.startDate || filters.endDate) {
    const dateFilter: Document = {};

    if (filters.startDate) {
      const start = new Date(filters.startDate);
      if (Number.isNaN(start.getTime())) {
        throw new Error("Invalid start date");
      }
      dateFilter.$gte = start;
    }

    if (filters.endDate) {
      const end = new Date(filters.endDate);
      if (Number.isNaN(end.getTime())) {
        throw new Error("Invalid end date");
      }
      end.setHours(23, 59, 59, 999);
      dateFilter.$lte = end;
    }

    match.createdAt = dateFilter;
  }

  if (filters.search?.trim()) {
    const search = filters.search.trim();
    const searchConditions: Document[] = [];

    if (ObjectId.isValid(search)) {
      searchConditions.push({ _id: new ObjectId(search) });
    }

    const users = await database.collection("user")
      .find({
        $or: [
          { name: { $regex: search, $options: "i" } },
          { email: { $regex: search, $options: "i" } },
        ],
      })
      .project({ _id: 1 })
      .limit(100)
      .toArray();

    const userIds = users.map((user) => user._id);

    if (userIds.length) {
      searchConditions.push(
        { buyerId: { $in: userIds } },
        { sellerId: { $in: userIds } }
      );
    }

    if (searchConditions.length) {
      match.$or = searchConditions;
    } else {
      return {
        orders: [],
        pagination: { page, limit, total: 0, totalPages: 0 },
      };
    }
  }

  const [result] = await database.collection("orders").aggregate([
    { $match: match },
    { $sort: { createdAt: -1 } },
    {
      $facet: {
        records: [
          { $skip: (page - 1) * limit },
          { $limit: limit },
          {
            $lookup: {
              from: "user",
              localField: "buyerId",
              foreignField: "_id",
              as: "buyer",
            },
          },
          {
            $lookup: {
              from: "user",
              localField: "sellerId",
              foreignField: "_id",
              as: "seller",
            },
          },
          {
            $unwind: {
              path: "$buyer",
              preserveNullAndEmptyArrays: true,
            },
          },
          {
            $unwind: {
              path: "$seller",
              preserveNullAndEmptyArrays: true,
            },
          },
          {
            $project: {
              listingId: 1,
              listingSnapshot: 1,
              shippingDetails: 1,
              amount: 1,
              status: 1,
              paymentStatus: 1,
              createdAt: 1,
              paidAt: 1,
              shippedAt: 1,
              deliveredAt: 1,
              buyer: { name: "$buyer.name", email: "$buyer.email" },
              seller: { name: "$seller.name", email: "$seller.email" },
            },
          },
        ],
        total: [{ $count: "count" }],
      },
    },
  ]).toArray();

  const total = result?.total?.[0]?.count || 0;

  return {
    orders: result?.records || [],
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function getAdminOrderDetails(orderId: string) {
  if (!ObjectId.isValid(orderId)) {
    throw new Error("Invalid order ID");
  }

  const database = getDatabase();

  const [order] = await database.collection("orders").aggregate([
    { $match: { _id: new ObjectId(orderId) } },
    {
      $lookup: {
        from: "user",
        localField: "buyerId",
        foreignField: "_id",
        as: "buyer",
      },
    },
    {
      $lookup: {
        from: "user",
        localField: "sellerId",
        foreignField: "_id",
        as: "seller",
      },
    },
    {
      $lookup: {
        from: "payments",
        localField: "_id",
        foreignField: "orderId",
        as: "payments",
      },
    },
    {
      $unwind: {
        path: "$buyer",
        preserveNullAndEmptyArrays: true,
      },
    },
    {
      $unwind: {
        path: "$seller",
        preserveNullAndEmptyArrays: true,
      },
    },
    {
      $project: {
        listingId: 1,
        listingSnapshot: 1,
        shippingDetails: 1,
        amount: 1,
        status: 1,
        paymentStatus: 1,
        createdAt: 1,
        updatedAt: 1,
        paidAt: 1,
        shippedAt: 1,
        deliveredAt: 1,
        buyer: { name: "$buyer.name", email: "$buyer.email" },
        seller: { name: "$seller.name", email: "$seller.email" },
        payments: {
          transactionId: 1,
          amount: 1,
          currency: 1,
          method: 1,
          status: 1,
          createdAt: 1,
        },
      },
    },
  ]).toArray();

  if (!order) {
    throw new Error("Order not found");
  }

  return order;
}
