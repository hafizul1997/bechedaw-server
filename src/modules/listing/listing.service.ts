
import { ObjectId } from "mongodb";
import { client, getDatabase } from "../../config/database.js";

export interface CreateListingInput {
  title: string;
  description: string;
  images: string[];
  price: number;
  categoryId: string;
  condition: "new" | "like-new" | "used" | "refurbished";
  location: string;
  sellerId: string;
}

export interface UpdateListingInput {
  title?: string;
  description?: string;
  images?: string[];
  price?: number;
  categoryId?: string;
  condition?: "new" | "like-new" | "used" | "refurbished";
  location?: string;
}

export async function createListing(input: CreateListingInput) {
  const database = getDatabase();

  if (!ObjectId.isValid(input.categoryId)) {
    throw new Error("Invalid category ID");
  }

  if (!ObjectId.isValid(input.sellerId)) {
    throw new Error("Invalid seller ID");
  }

  const categoryId = new ObjectId(input.categoryId);
  const sellerId = new ObjectId(input.sellerId);
  const session = client.startSession();

  let createdListing: Record<string, unknown> | null = null;

  try {
    await session.withTransaction(async () => {
      // Serialize listing creation against deletion of this category.
      await database.collection("categoryLocks").updateOne(
        { _id: categoryId },
        { $inc: { version: 1 } },
        { upsert: true, session }
      );

      const category = await database.collection("categories").findOne(
        {
          _id: categoryId,
          isActive: true,
        },
        { session }
      );

      if (!category) {
        throw new Error("Category not found or inactive");
      }

      const now = new Date();

      const listing = {
        title: input.title,
        description: input.description,
        images: input.images,
        price: input.price,
        categoryId,
        condition: input.condition,
        location: input.location,
        sellerId,
        status: "pending",
        isFeatured: false,
        views: 0,
        createdAt: now,
        updatedAt: now,
      };

      const result = await database.collection("listings").insertOne(
        listing,
        { session }
      );

      createdListing = {
        _id: result.insertedId,
        ...listing,
      };
    });

    if (!createdListing) {
      throw new Error("Listing creation failed");
    }

    return createdListing;
  } finally {
    await session.endSession();
  }
}

export async function updateSellerListing(
  listingId: string,
  sellerId: string,
  input: UpdateListingInput
) {
  const database = getDatabase();

  if (!ObjectId.isValid(listingId) || !ObjectId.isValid(sellerId)) {
    throw new Error("Invalid listing or seller ID");
  }

  const listingObjectId = new ObjectId(listingId);
  const sellerObjectId = new ObjectId(sellerId);
  const session = client.startSession();

  let updatedListing: Record<string, unknown> | null = null;

  try {
    await session.withTransaction(async () => {
      if (input.categoryId !== undefined) {
        if (!ObjectId.isValid(input.categoryId)) {
          throw new Error("Invalid category ID");
        }

        const categoryId = new ObjectId(input.categoryId);

        await database.collection("categoryLocks").updateOne(
          { _id: categoryId },
          { $inc: { version: 1 } },
          { upsert: true, session }
        );

        const category = await database.collection("categories").findOne(
          {
            _id: categoryId,
            isActive: true,
          },
          { session }
        );

        if (!category) {
          throw new Error("Category not found or inactive");
        }
      }

      const updateData: Record<string, unknown> = {
        ...input,
        updatedAt: new Date(),
        status: "pending",
      };

      if (input.categoryId !== undefined) {
        updateData.categoryId = new ObjectId(input.categoryId);
      }

      const result = await database.collection("listings").updateOne(
        {
          _id: listingObjectId,
          sellerId: sellerObjectId,
          status: { $in: ["pending", "approved", "rejected"] },
        },
        {
          $set: updateData,
        },
        { session }
      );

      if (result.matchedCount === 0) {
        throw new Error("Listing not found or you cannot update this listing");
      }

      updatedListing = await database.collection("listings").findOne(
        {
          _id: listingObjectId,
          sellerId: sellerObjectId,
        },
        { session }
      );
    });

    return updatedListing;
  } finally {
    await session.endSession();
  }
}

export async function deleteSellerListing(
  listingId: string,
  sellerId: string
) {
  const database = getDatabase();

  if (!ObjectId.isValid(listingId) || !ObjectId.isValid(sellerId)) {
    throw new Error("Invalid listing or seller ID");
  }

  const listingObjectId = new ObjectId(listingId);
  const sellerObjectId = new ObjectId(sellerId);

  const listing = await database.collection("listings").findOne({
  _id: listingObjectId,
  sellerId: sellerObjectId,
  status: { $in: ["pending", "approved", "rejected"] },
});

  if (!listing) {
    throw new Error(
      "Listing not found, already sold, or you cannot delete this listing"
    );
  }

  // Prevent deleting listings linked to existing orders
  const existingOrder = await database.collection("orders").findOne({
    listingId: listingObjectId,
  });

  if (existingOrder) {
    throw new Error("Cannot delete a listing with existing orders");
  }

 const result = await database.collection("listings").deleteOne({
  _id: listingObjectId,
  sellerId: sellerObjectId,
  status: { $in: ["pending", "approved", "rejected"] },
});

  if (result.deletedCount === 0) {
    throw new Error(
      "Listing not found, already sold, or you cannot delete this listing"
    );
  }

  return {
    deleted: true,
    listingId,
  };
}