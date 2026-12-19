
import { ObjectId } from "mongodb";
import { getDatabase } from "../../config/database.js";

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

  const listing = await database.collection("listings").findOne({
    _id: listingId,
    status: "approved",
  });

  if (!listing) {
    throw new Error("Listing not found or unavailable");
  }

  if (listing.sellerId.equals(buyerId)) {
    throw new Error("You cannot order your own listing");
  }

  const buyer = await database.collection("user").findOne({
    _id: buyerId,
    role: "buyer",
  });

  if (!buyer) {
    throw new Error("Buyer account not found");
  }

  const order = {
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
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const result = await database.collection("orders").insertOne(order);

  return {
    _id: result.insertedId,
    ...order,
  };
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