
import { MongoClient, type Db } from "mongodb";
import "dotenv/config";

const uri = process.env.MONGODB_URI;

if (!uri) {
  throw new Error("MONGODB_URI is missing from environment variables");
}

const client = new MongoClient(uri);

let database: Db | null = null;
let isConnected = false;

export async function connectDatabase(): Promise<void> {
  if (isConnected) return;

  try {
    await client.connect();

    database = client.db("bechedaw");
    await database.command({ ping: 1 });

    // Prevent duplicate category names regardless of letter case.
    await database.collection("categories").createIndex(
      { name: 1 },
      {
        unique: true,
        collation: { locale: "en", strength: 2 },
        name: "unique_category_name_case_insensitive",
      }
    );
    // Prevent duplicate pending seller applications.
    await database.collection("sellerApplications").createIndex(
      { userId: 1 },
      {
        unique: true,
        partialFilterExpression: { status: "pending" },
        name: "unique_pending_seller_application_per_user",
      }
    );

    // Prevent duplicate Stripe Checkout Session records.
    await database.collection("payments").createIndex(
      { stripeSessionId: 1 },
      {
        unique: true,
        name: "unique_stripe_checkout_session",
      }
    );

    // Allow only one successful payment per order.
    await database.collection("payments").createIndex(
      { orderId: 1 },
      {
        unique: true,
        partialFilterExpression: { status: "paid" },
        name: "unique_successful_payment_per_order",
      }
    );
            // Allow only one review per order.
    await database.collection("reviews").createIndex(
      { orderId: 1 },
      {
        unique: true,
        name: "unique_review_per_order",
      }
    );
    console.log("Database indexes created successfully");

    isConnected = true;
    console.log("MongoDB connected successfully");
  } catch (error) {
    console.error("MongoDB connection failed:", error);
    throw error;
  }
}
export function getDatabase(): Db {
  if (!database || !isConnected) {
    throw new Error("Database is not connected");
  }

  return database;
}

export { client };
