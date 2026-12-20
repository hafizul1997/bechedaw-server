
import { ObjectId } from "mongodb";
import { getDatabase } from "../../config/database.js";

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

  const category = await database.collection("categories").findOne({
    _id: new ObjectId(input.categoryId),
    isActive: true,
  });

  if (!category) {
    throw new Error("Category not found or inactive");
  }

  const listing = {
    title: input.title,
    description: input.description,
    images: input.images,
    price: input.price,
    categoryId: new ObjectId(input.categoryId),
    condition: input.condition,
    location: input.location,
    sellerId: new ObjectId(input.sellerId),
    status: "pending",
    isFeatured: false,
    views: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const result = await database.collection("listings").insertOne(listing);

  return {
    _id: result.insertedId,
    ...listing,
  };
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

  if (input.categoryId !== undefined) {
    if (!ObjectId.isValid(input.categoryId)) {
      throw new Error("Invalid category ID");
    }

    const category = await database.collection("categories").findOne({
      _id: new ObjectId(input.categoryId),
      isActive: true,
    });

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
      _id: new ObjectId(listingId),
      sellerId: new ObjectId(sellerId),
      status: { $in: ["pending", "approved", "rejected"] },
    },
    {
      $set: updateData,
    }
  );

  if (result.matchedCount === 0) {
    throw new Error("Listing not found or you cannot update this listing");
  }

  return database.collection("listings").findOne({
    _id: new ObjectId(listingId),
    sellerId: new ObjectId(sellerId),
  });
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