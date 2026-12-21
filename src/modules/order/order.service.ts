
import { ObjectId } from "mongodb";
import { client, getDatabase } from "../../config/database.js";

export interface CreateOrderInput {
  listingId: string;
  buyerId: string;
  shippingDetails: {
    recipientName: string;
    phone: string;
    address: string;
    city: string;
    postalCode?: string;
  };
}

export async function createOrder(input: CreateOrderInput) {
  const database = getDatabase();

  if (
    !ObjectId.isValid(input.listingId) ||
    !ObjectId.isValid(input.buyerId)
  ) {
    throw new Error("Invalid listing or buyer ID");
  }

  const listingId = new ObjectId(input.listingId);
  const buyerId = new ObjectId(input.buyerId);
  const orderId = new ObjectId();

  const session = client.startSession();

  let createdOrder: Record<string, unknown> | null = null;

  try {
    await session.withTransaction(async () => {
      const listing = await database.collection("listings").findOne(
        {
          _id: listingId,
          status: "approved",
        },
        { session }
      );

      if (!listing) {
        throw new Error("Listing not found or unavailable");
      }

      if (listing.sellerId.toString() === buyerId.toString()) {
        throw new Error("You cannot order your own listing");
      }

      // Support both new "user" and legacy "buyer" roles.
      const buyer = await database.collection("user").findOne(
        {
          _id: buyerId,
          role: { $in: ["buyer", "user"] },
        },
        { session }
      );

      if (!buyer) {
        throw new Error("Buyer account not found");
      }

      const now = new Date();

      // Atomically reserve the listing for this order.
      const reservation = await database.collection("listings").updateOne(
        {
          _id: listingId,
          status: "approved",
        },
        {
          $set: {
            status: "reserved",
            reservedOrderId: orderId,
            reservedAt: now,
            updatedAt: now,
          },
        },
        { session }
      );

      if (reservation.matchedCount === 0) {
        throw new Error("Listing not found or unavailable");
      }

      const order = {
        _id: orderId,
        listingId,
        buyerId,
        sellerId: listing.sellerId,
        listingSnapshot: {
          title: listing.title,
          image: listing.images?.[0] ?? null,
          price: listing.price,
        },
        shippingDetails: input.shippingDetails,
        amount: listing.price,
        paymentStatus: "pending",
        status: "pending",
        createdAt: now,
        updatedAt: now,
      };

      await database.collection("orders").insertOne(order, { session });

      createdOrder = order;
    });

    if (!createdOrder) {
      throw new Error("Order creation failed");
    }

    return createdOrder;
  } finally {
    await session.endSession();
  }
}

export async function getBuyerOrders(buyerId: string) {
  const database = getDatabase();

  if (!ObjectId.isValid(buyerId)) {
    throw new Error("Invalid buyer ID");
  }

  const orders = await database
    .collection("orders")
    .find({
      buyerId: new ObjectId(buyerId),
    })
    .sort({ createdAt: -1 })
    .toArray();

  return orders;
}

export async function getSellerSales(sellerId: string) {
  const database = getDatabase();

  if (!ObjectId.isValid(sellerId)) {
    throw new Error("Invalid seller ID");
  }

  const sales = await database
    .collection("orders")
    .find({
      sellerId: new ObjectId(sellerId),
    })
    .sort({ createdAt: -1 })
    .toArray();

  return sales;
}

export async function shipOrder(
  orderId: string,
  sellerId: string
) {
  const database = getDatabase();

  if (
    !ObjectId.isValid(orderId) ||
    !ObjectId.isValid(sellerId)
  ) {
    throw new Error("Invalid order or seller ID");
  }

  const result = await database.collection("orders").updateOne(
    {
      _id: new ObjectId(orderId),
      sellerId: new ObjectId(sellerId),
      paymentStatus: "paid",
      status: "confirmed",
    },
    {
      $set: {
        status: "shipped",
        shippedAt: new Date(),
        updatedAt: new Date(),
      },
    }
  );

  if (result.matchedCount === 0) {
    throw new Error("Order not found or cannot be shipped");
  }

  return await database.collection("orders").findOne({
    _id: new ObjectId(orderId),
    sellerId: new ObjectId(sellerId),
  });
}

export async function markOrderDelivered(
  orderId: string,
  buyerId: string
) {
  const database = getDatabase();

  if (
    !ObjectId.isValid(orderId) ||
    !ObjectId.isValid(buyerId)
  ) {
    throw new Error("Invalid order or buyer ID");
  }

  const result = await database.collection("orders").updateOne(
    {
      _id: new ObjectId(orderId),
      buyerId: new ObjectId(buyerId),
      status: "shipped",
      paymentStatus: "paid",
    },
    {
      $set: {
        status: "delivered",
        deliveredAt: new Date(),
        updatedAt: new Date(),
      },
    }
  );

  if (result.matchedCount === 0) {
    throw new Error("Order not found or cannot be marked as delivered");
  }

  return await database.collection("orders").findOne({
    _id: new ObjectId(orderId),
    buyerId: new ObjectId(buyerId),
  });
}
