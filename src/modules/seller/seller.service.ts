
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
