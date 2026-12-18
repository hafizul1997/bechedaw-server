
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
await database.collection("sellerApplications").createIndex(
  { userId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: "pending",
    },
    name: "unique_pending_seller_application_per_user",
  }
);

console.log("Seller application unique index created");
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
