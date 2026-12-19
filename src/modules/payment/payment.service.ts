
import { ObjectId } from "mongodb";
import { getDatabase } from "../../config/database.js";
import { getStripe } from "../../config/stripe.js";
import Stripe from "stripe";
export async function createCheckoutSession(
  orderId: string,
  buyerId: string
) {
  if (!ObjectId.isValid(orderId) || !ObjectId.isValid(buyerId)) {
    throw new Error("Invalid order or buyer ID");
  }

  const database = getDatabase();
  const stripe = getStripe();

  const order = await database.collection("orders").findOne({
    _id: new ObjectId(orderId),
    buyerId: new ObjectId(buyerId),
  });

  if (!order) {
    throw new Error("Order not found");
  }

  if (order.paymentStatus === "paid") {
    throw new Error("Order is already paid");
  }

  if (order.status !== "pending" || order.paymentStatus !== "pending") {
    throw new Error("Order is not eligible for payment");
  }

  const currency = (process.env.STRIPE_CURRENCY || "aed").toLowerCase();
  const amount = Number(order.amount);

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Invalid order amount");
  }

  // AED uses 2 decimal places for Stripe amounts.
  const amountInMinorUnits = Math.round(amount * 100);

  const clientUrl = process.env.CLIENT_URL || "http://localhost:3000";

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    line_items: [
      {
        price_data: {
          currency,
          product_data: {
            name: order.listingSnapshot?.title || "Bechedaw Order",
          },
          unit_amount: amountInMinorUnits,
        },
        quantity: 1,
      },
    ],
    metadata: {
      orderId: order._id.toString(),
      buyerId: buyerId,
    },
    success_url: `${clientUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${clientUrl}/payment/cancel?order_id=${orderId}`,
  });

  return {
    sessionId: session.id,
    checkoutUrl: session.url,
  };
}

export async function completeCheckoutPayment(
  session: Stripe.Checkout.Session
) {
  if (session.payment_status !== "paid" || session.mode !== "payment") {
    throw new Error("Stripe payment is not completed");
  }

  const orderId = session.metadata?.orderId;
  const buyerId = session.metadata?.buyerId;

  if (
    !orderId ||
    !buyerId ||
    !ObjectId.isValid(orderId) ||
    !ObjectId.isValid(buyerId)
  ) {
    throw new Error("Invalid Stripe payment metadata");
  }

  const database = getDatabase();
  const currency = (process.env.STRIPE_CURRENCY || "aed").toLowerCase();

  const order = await database.collection("orders").findOne({
    _id: new ObjectId(orderId),
    buyerId: new ObjectId(buyerId),
  });

  if (!order) {
    throw new Error("Order not found for Stripe payment");
  }

  const expectedAmount = Math.round(Number(order.amount) * 100);

  if (
    session.amount_total !== expectedAmount ||
    session.currency !== currency
  ) {
    throw new Error("Stripe payment amount or currency mismatch");
  }

  // Do not allow a different Checkout Session to pay an already-paid order.
  if (order.paymentStatus === "paid") {
    if (order.stripeCheckoutSessionId !== session.id) {
      throw new Error("Order has already been paid with another session");
    }
  } else {
    const result = await database.collection("orders").updateOne(
      {
        _id: new ObjectId(orderId),
        buyerId: new ObjectId(buyerId),
        paymentStatus: "pending",
        status: "pending",
      },
      {
        $set: {
          paymentStatus: "paid",
          status: "confirmed",
          stripeCheckoutSessionId: session.id,
          paidAt: new Date(),
          updatedAt: new Date(),
        },
      }
    );

    if (result.matchedCount === 0) {
      throw new Error("Order is no longer eligible for payment");
    }
  }

  const payments = database.collection("payments");

  await payments.createIndex(
    { stripeSessionId: 1 },
    { unique: true, name: "unique_stripe_checkout_session" }
  );

  await payments.createIndex(
    { orderId: 1 },
    {
      unique: true,
      partialFilterExpression: { status: "paid" },
      name: "unique_successful_payment_per_order",
    }
  );

  const transactionId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.id;

  await payments.updateOne(
    { stripeSessionId: session.id },
    {
      $setOnInsert: {
        orderId: new ObjectId(orderId),
        buyerId: new ObjectId(buyerId),
        sellerId: order.sellerId,
        transactionId,
        stripeSessionId: session.id,
        amount: order.amount,
        currency,
        method: "stripe",
        status: "paid",
        createdAt: new Date(),
        gatewayResponse: {
          paymentIntent: session.payment_intent,
          paymentStatus: session.payment_status,
          amountTotal: session.amount_total,
          currency: session.currency,
        },
      },
    },
    { upsert: true }
  );

  return { success: true };
}
import type { Document } from "mongodb";

type PaymentHistoryOptions = {
  page?: number;
  limit?: number;
  status?: string;
};

async function getPaymentHistory(
  ownerField: "buyerId" | "sellerId" | null,
  ownerId: string | null,
  options: PaymentHistoryOptions = {}
) {
  const database = getDatabase();

  const page = Math.max(1, Number(options.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(options.limit) || 10));
  const skip = (page - 1) * limit;

  const match: Document = {};

  if (ownerField && ownerId && ObjectId.isValid(ownerId)) {
    match[ownerField] = new ObjectId(ownerId);
  }

  if (options.status) {
    match.status = options.status;
  }

  const payments = database.collection("payments");

  const pipeline: Document[] = [
    { $match: match },
    { $sort: { createdAt: -1 } },
    {
      $facet: {
        records: [
          { $skip: skip },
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
              transactionId: 1,
              orderId: 1,
              amount: 1,
              currency: 1,
              method: 1,
              status: 1,
              createdAt: 1,
              buyer: {
                name: "$buyer.name",
                email: "$buyer.email",
              },
              seller: {
                name: "$seller.name",
                email: "$seller.email",
              },
            },
          },
        ],
        total: [{ $count: "count" }],
      },
    },
  ];

  const [result] = await payments.aggregate(pipeline).toArray();

  return {
    payments: result?.records || [],
    pagination: {
      page,
      limit,
      total: result?.total?.[0]?.count || 0,
      totalPages: Math.ceil(
        (result?.total?.[0]?.count || 0) / limit
      ),
    },
  };
}

export async function getBuyerPaymentHistory(
  buyerId: string,
  options: PaymentHistoryOptions = {}
) {
  return getPaymentHistory("buyerId", buyerId, options);
}

export async function getSellerPaymentHistory(
  sellerId: string,
  options: PaymentHistoryOptions = {}
) {
  return getPaymentHistory("sellerId", sellerId, options);
}

export async function getAdminPaymentHistory(
  options: PaymentHistoryOptions = {}
) {
  return getPaymentHistory(null, null, options);
}

export async function getAdminRevenueSummary() {
  const database = getDatabase();

  const result = await database.collection("payments").aggregate([
    {
      $group: {
        _id: "$status",
        totalAmount: { $sum: "$amount" },
        transactionCount: { $sum: 1 },
      },
    },
  ]).toArray();

  const summary = {
    totalRevenue: 0,
    paidTransactions: 0,
    refundedAmount: 0,
    refundedTransactions: 0,
    failedTransactions: 0,
    pendingTransactions: 0,
  };

  for (const item of result) {
    if (item._id === "paid") {
      summary.totalRevenue = item.totalAmount;
      summary.paidTransactions = item.transactionCount;
    }

    if (item._id === "refunded") {
      summary.refundedAmount = item.totalAmount;
      summary.refundedTransactions = item.transactionCount;
    }

    if (item._id === "failed") {
      summary.failedTransactions = item.transactionCount;
    }

    if (item._id === "pending") {
      summary.pendingTransactions = item.transactionCount;
    }
  }

  return summary;
}


export async function refundOrderPayment(orderId: string) {
  if (!ObjectId.isValid(orderId)) {
    throw new Error("Invalid order ID");
  }

  const database = getDatabase();
  const stripe = getStripe();
  const orderObjectId = new ObjectId(orderId);

  const order = await database.collection("orders").findOne({
    _id: orderObjectId,
  });

  if (!order) {
    throw new Error("Order not found");
  }

  const payments = database.collection("payments");

  // Find both paid and previously refunded payment.
  const payment = await payments.findOne({
    orderId: orderObjectId,
    method: "stripe",
    status: { $in: ["paid", "refunded"] },
  });

  if (!payment) {
    throw new Error("Successful Stripe payment not found");
  }

  const paymentIntent = payment.gatewayResponse?.paymentIntent;

  const paymentIntentId =
    typeof paymentIntent === "string"
      ? paymentIntent
      : paymentIntent &&
          typeof paymentIntent === "object" &&
          "id" in paymentIntent
        ? String(paymentIntent.id)
        : null;

  if (!paymentIntentId || !paymentIntentId.startsWith("pi_")) {
    throw new Error("Valid Stripe Payment Intent not found");
  }

  let refund: Stripe.Refund;

  if (payment.status === "refunded") {
    // Recovery: Stripe refund already exists.
    if (!payment.refundId) {
      throw new Error("Existing refund ID not found");
    }

    refund = await stripe.refunds.retrieve(payment.refundId);
  } else {
    if (order.paymentStatus !== "paid") {
      throw new Error("Only paid orders can be refunded");
    }

    // Idempotency prevents duplicate Stripe refunds.
    refund = await stripe.refunds.create(
      {
        payment_intent: paymentIntentId,
      },
      {
        idempotencyKey: `bechedaw-refund-${payment._id.toString()}`,
      }
    );
  }

  if (refund.status !== "succeeded") {
    throw new Error("Stripe refund has not succeeded yet");
  }

  const refundDate = new Date();

  // Update payment first. A retry can recover the order update.
  await payments.updateOne(
    {
      _id: payment._id,
      status: "paid",
    },
    {
      $set: {
        status: "refunded",
        refundId: refund.id,
        refundedAt: refundDate,
        updatedAt: refundDate,
      },
    }
  );

  // Confirm payment state before updating the order.
  const updatedPayment = await payments.findOne({
    _id: payment._id,
    status: "refunded",
    refundId: refund.id,
  });

  if (!updatedPayment) {
    throw new Error("Payment refund database update failed");
  }

  // This also repairs an order if a previous attempt failed here.
  const orderUpdate = await database.collection("orders").updateOne(
    {
      _id: orderObjectId,
      paymentStatus: { $in: ["paid", "refunded"] },
    },
    {
      $set: {
        paymentStatus: "refunded",
        status: "refunded",
        refundedAt: refundDate,
        updatedAt: refundDate,
      },
    }
  );

  if (orderUpdate.matchedCount === 0) {
    const latestOrder = await database.collection("orders").findOne({
      _id: orderObjectId,
      paymentStatus: "refunded",
    });

    if (!latestOrder) {
      throw new Error("Refund succeeded but order database update failed");
    }
  }

  return {
    orderId,
    refundId: refund.id,
    amount: payment.amount,
    currency: payment.currency,
    paymentStatus: "refunded",
    orderStatus: "refunded",
  };
}
