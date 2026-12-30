
import { ObjectId, type Document } from "mongodb";
import { client, getDatabase } from "../../config/database.js";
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

  const orderObjectId = new ObjectId(orderId);
  const buyerObjectId = new ObjectId(buyerId);

  const order = await database.collection("orders").findOne({
    _id: orderObjectId,
    buyerId: buyerObjectId,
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

  // Reuse an existing open session.
  if (order.stripeCheckoutSessionId) {
    const existingSession = await stripe.checkout.sessions.retrieve(
      order.stripeCheckoutSessionId
    );

    if (existingSession.status === "open" && existingSession.url) {
      return {
        sessionId: existingSession.id,
        checkoutUrl: existingSession.url,
      };
    }

    if (existingSession.status === "complete") {
      throw new Error("Checkout Session has already completed");
    }
  }

  // Confirm that this order still owns the listing reservation.
  const listing = await database.collection("listings").findOne({
    _id: order.listingId,
    status: "reserved",
    reservedOrderId: orderObjectId,
  });

  if (!listing) {
    throw new Error("Listing reservation not found");
  }

  const currency = (process.env.STRIPE_CURRENCY || "aed").toLowerCase();
  const amount = Number(order.amount);

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Invalid order amount");
  }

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
      orderId: orderObjectId.toString(),
      buyerId: buyerObjectId.toString(),
    },
    success_url: `${clientUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${clientUrl}/payment/cancel?order_id=${orderId}`,
  }, {
    idempotencyKey: `bechedaw-checkout-${orderObjectId.toString()}-${order.stripeCheckoutSessionId?.toString() || "initial"}`,
  });

  try {
    const sessionFilter: Document = {
      _id: orderObjectId,
      buyerId: buyerObjectId,
      status: "pending",
      paymentStatus: "pending",
    };

    if (order.stripeCheckoutSessionId) {
      sessionFilter.stripeCheckoutSessionId =
        order.stripeCheckoutSessionId;
    } else {
      sessionFilter.stripeCheckoutSessionId = { $exists: false };
    }

    const result = await database.collection("orders").updateOne(
      sessionFilter,
      {
        $set: {
          stripeCheckoutSessionId: session.id,
          updatedAt: new Date(),
        },
      }
    );

    if (result.matchedCount === 0) {
      throw new Error("Could not save Checkout Session to order");
    }
  } catch (error) {
    let shouldExpireSession = false;

    try {
      const latestOrder = await database.collection("orders").findOne({
        _id: orderObjectId,
        buyerId: buyerObjectId,
      });

      if (
        latestOrder?.stripeCheckoutSessionId === session.id &&
        latestOrder.status === "pending" &&
        latestOrder.paymentStatus === "pending" &&
        session.url
      ) {
        return {
          sessionId: session.id,
          checkoutUrl: session.url,
        };
      }

      shouldExpireSession =
        !latestOrder ||
        latestOrder.status !== "pending" ||
        latestOrder.paymentStatus !== "pending" ||
        (
          Boolean(latestOrder.stripeCheckoutSessionId) &&
          latestOrder.stripeCheckoutSessionId !== session.id
        );
    } catch {
      // Keep the session available for a safe retry if the database is unavailable.
    }

    if (shouldExpireSession) {
      try {
        await stripe.checkout.sessions.expire(session.id);
      } catch {
        // Preserve the original error.
      }
    }

    throw error;
  }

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

  const orderObjectId = new ObjectId(orderId);
  const buyerObjectId = new ObjectId(buyerId);

  const expectedOrder = await database.collection("orders").findOne({
    _id: orderObjectId,
    buyerId: buyerObjectId,
  });

  if (!expectedOrder) {
    throw new Error("Order not found for Stripe payment");
  }

  const expectedAmount = Math.round(Number(expectedOrder.amount) * 100);

  if (
    !Number.isFinite(expectedAmount) ||
    session.amount_total !== expectedAmount ||
    session.currency !== currency
  ) {
    throw new Error("Stripe payment amount or currency mismatch");
  }

  const mongoSession = client.startSession();

  try {
    await mongoSession.withTransaction(async () => {
      const orders = database.collection("orders");
      const listings = database.collection("listings");
      const payments = database.collection("payments");

      const order = await orders.findOne(
        {
          _id: orderObjectId,
          buyerId: buyerObjectId,
        },
        { session: mongoSession }
      );

      if (!order) {
        throw new Error("Order not found");
      }

      if (order.stripeCheckoutSessionId !== session.id) {
        throw new Error("Stripe Checkout Session does not match this order");
      }

      if (order.paymentStatus === "paid") {
        if (order.status !== "confirmed") {
          throw new Error("Paid order has an invalid order status");
        }
      } else if (
        order.paymentStatus !== "pending" ||
        order.status !== "pending"
      ) {
        throw new Error("Order is no longer eligible for payment");
      }

      // The listing must still be reserved by this exact order.
      const listingFilter = {
        _id: order.listingId,
        reservedOrderId: orderObjectId,
        status: order.paymentStatus === "paid" ? "sold" : "reserved",
      };

      const listing = await listings.findOne(
        listingFilter,
        { session: mongoSession }
      );

      if (!listing) {
        throw new Error("Listing reservation does not belong to this order");
      }

      if (order.paymentStatus !== "paid") {
        const listingUpdate = await listings.updateOne(
          {
            _id: order.listingId,
            status: "reserved",
            reservedOrderId: orderObjectId,
          },
          {
            $set: {
              status: "sold",
              soldAt: new Date(),
              updatedAt: new Date(),
            },
          },
          { session: mongoSession }
        );

        if (listingUpdate.matchedCount === 0) {
          throw new Error("Could not mark listing as sold");
        }

        const orderUpdate = await orders.updateOne(
          {
            _id: orderObjectId,
            buyerId: buyerObjectId,
            paymentStatus: "pending",
            status: "pending",
            stripeCheckoutSessionId: session.id,
          },
          {
            $set: {
              paymentStatus: "paid",
              status: "confirmed",
              paidAt: new Date(),
              updatedAt: new Date(),
            },
          },
          { session: mongoSession }
        );

        if (orderUpdate.matchedCount === 0) {
          throw new Error("Order payment update failed");
        }
      }

      const transactionId =
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.id;

      await payments.updateOne(
        { stripeSessionId: session.id },
        {
          $setOnInsert: {
            orderId: orderObjectId,
            buyerId: buyerObjectId,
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
        {
          upsert: true,
          session: mongoSession,
        }
      );
    });

    return { success: true };
  } finally {
    await mongoSession.endSession();
  }
}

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

  const page = options.page === undefined ? 1 : Number(options.page);
  const limit = options.limit === undefined ? 10 : Number(options.limit);

  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    throw new Error("Invalid payment history pagination");
  }

  const skip = (page - 1) * limit;

  if (!Number.isSafeInteger(skip)) {
    throw new Error("Invalid payment history pagination");
  }

  const allowedStatuses = ["pending", "paid", "failed", "refunded"];

  if (
    options.status !== undefined &&
    !allowedStatuses.includes(options.status)
  ) {
    throw new Error("Invalid payment status filter");
  }

  const match: Document = {};

  if (ownerField !== null) {
    if (!ownerId || !ObjectId.isValid(ownerId)) {
      throw new Error("Invalid payment history owner ID");
    }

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
    if (!payment.refundId) {
      throw new Error("Existing refund ID not found");
    }

    refund = await stripe.refunds.retrieve(payment.refundId);
  } else {
    if (order.paymentStatus !== "paid") {
      throw new Error("Only paid orders can be refunded");
    }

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

  const updatedPayment = await payments.findOne({
    _id: payment._id,
    status: "refunded",
    refundId: refund.id,
  });

  if (!updatedPayment) {
    throw new Error("Payment refund database update failed");
  }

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

export async function expireCheckoutPayment(
  session: Stripe.Checkout.Session
) {
  const orderId = session.metadata?.orderId;
  const buyerId = session.metadata?.buyerId;

  // Ignore Stripe CLI fixture events without application metadata.
  if (!orderId && !buyerId) {
    console.log(
      "Ignoring expired Checkout Session without order metadata:",
      session.id
    );

    return { success: true, ignored: true };
  }

  if (
    !orderId ||
    !buyerId ||
    !ObjectId.isValid(orderId) ||
    !ObjectId.isValid(buyerId)
  ) {
    throw new Error("Invalid expired Checkout Session metadata");
  }

  const database = getDatabase();
  const mongoSession = client.startSession();

  const orderObjectId = new ObjectId(orderId);
  const buyerObjectId = new ObjectId(buyerId);

  try {
    await mongoSession.withTransaction(async () => {
      const orders = database.collection("orders");
      const listings = database.collection("listings");

      const order = await orders.findOne(
        {
          _id: orderObjectId,
          buyerId: buyerObjectId,
          stripeCheckoutSessionId: session.id,
        },
        { session: mongoSession }
      );

      // Duplicate webhook or order already processed.
      if (
        !order ||
        order.paymentStatus !== "pending" ||
        order.status !== "pending"
      ) {
        return;
      }

      const listingUpdate = await listings.updateOne(
        {
          _id: order.listingId,
          status: "reserved",
          reservedOrderId: orderObjectId,
        },
        {
          $set: {
            status: "approved",
            updatedAt: new Date(),
          },
          $unset: {
            reservedOrderId: "",
            reservedAt: "",
          },
        },
        { session: mongoSession }
      );

      if (listingUpdate.matchedCount === 0) {
        throw new Error("Could not release listing reservation");
      }

      const orderUpdate = await orders.updateOne(
        {
          _id: orderObjectId,
          buyerId: buyerObjectId,
          stripeCheckoutSessionId: session.id,
          paymentStatus: "pending",
          status: "pending",
        },
        {
          $set: {
            status: "cancelled",
            paymentStatus: "failed",
            cancelledAt: new Date(),
            cancellationReason: "checkout_session_expired",
            updatedAt: new Date(),
          },
        },
        { session: mongoSession }
      );

      if (orderUpdate.matchedCount === 0) {
        throw new Error("Could not cancel expired order");
      }
    });

    return { success: true };
  } finally {
    await mongoSession.endSession();
  }
}

export async function cancelBuyerPendingOrder(
  orderId: string,
  buyerId: string
) {
  if (!ObjectId.isValid(orderId) || !ObjectId.isValid(buyerId)) {
    throw new Error("Invalid order or buyer ID");
  }

  const database = getDatabase();
  const stripe = getStripe();

  const orderObjectId = new ObjectId(orderId);
  const buyerObjectId = new ObjectId(buyerId);

  const order = await database.collection("orders").findOne({
    _id: orderObjectId,
    buyerId: buyerObjectId,
  });

  if (!order) {
    throw new Error("Order not found");
  }

  if (order.paymentStatus === "paid") {
    throw new Error("Paid orders cannot be cancelled");
  }

  if (order.status !== "pending" || order.paymentStatus !== "pending") {
    throw new Error("Order cannot be cancelled");
  }

  // If a Stripe session exists, expire it before cancelling.
  if (order.stripeCheckoutSessionId) {
    let stripeSession = await stripe.checkout.sessions.retrieve(
      order.stripeCheckoutSessionId
    );

    if (stripeSession.status === "open") {
      try {
        await stripe.checkout.sessions.expire(stripeSession.id);
      } catch {
        // Retrieve again to safely handle a payment/cancellation race.
      }

      stripeSession = await stripe.checkout.sessions.retrieve(
        order.stripeCheckoutSessionId
      );
    }

    if (
      stripeSession.status === "complete" &&
      stripeSession.payment_status === "paid"
    ) {
      await completeCheckoutPayment(stripeSession);
      throw new Error("Payment completed; paid orders cannot be cancelled");
    }

    if (stripeSession.status !== "expired") {
      throw new Error("Checkout payment is still processing");
    }

    await expireCheckoutPayment(stripeSession);

    return { success: true };
  }

  // No Checkout Session exists. Cancel order and release listing atomically.
  const mongoSession = client.startSession();

  try {
    await mongoSession.withTransaction(async () => {
      const orders = database.collection("orders");
      const listings = database.collection("listings");

      const currentOrder = await orders.findOne(
        {
          _id: orderObjectId,
          buyerId: buyerObjectId,
          status: "pending",
          paymentStatus: "pending",
          stripeCheckoutSessionId: { $exists: false },
        },
        { session: mongoSession }
      );

      if (!currentOrder) {
        throw new Error("Order cannot be cancelled");
      }

      const listingUpdate = await listings.updateOne(
        {
          _id: currentOrder.listingId,
          status: "reserved",
          reservedOrderId: orderObjectId,
        },
        {
          $set: {
            status: "approved",
            updatedAt: new Date(),
          },
          $unset: {
            reservedOrderId: "",
            reservedAt: "",
          },
        },
        { session: mongoSession }
      );

      if (listingUpdate.matchedCount === 0) {
        throw new Error("Could not release listing reservation");
      }

      const orderUpdate = await orders.updateOne(
        {
          _id: orderObjectId,
          buyerId: buyerObjectId,
          status: "pending",
          paymentStatus: "pending",
          stripeCheckoutSessionId: { $exists: false },
        },
        {
          $set: {
            status: "cancelled",
            paymentStatus: "failed",
            cancelledAt: new Date(),
            cancellationReason: "buyer_cancelled",
            updatedAt: new Date(),
          },
        },
        { session: mongoSession }
      );

      if (orderUpdate.matchedCount === 0) {
        throw new Error("Could not cancel order");
      }
    });

    return { success: true };
  } finally {
    await mongoSession.endSession();
  }
}
