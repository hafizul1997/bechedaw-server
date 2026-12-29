import { ObjectId } from "mongodb";
import { getDatabase } from "../../config/database.js";

export interface CreateCategoryInput {
  name: string;
  description: string;
  image: string;
}

export interface UpdateCategoryInput {
  name?: string;
  description?: string;
  image?: string;
  isActive?: boolean;
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function createCategory(input: CreateCategoryInput) {
  const database = getDatabase();
  const categories = database.collection("categories");

  const existingCategory = await categories.findOne({
    name: { $regex: `^${escapeRegex(input.name)}$`, $options: "i" },
  });

  if (existingCategory) {
    throw new Error("Category already exists");
  }

  const category = {
    name: input.name,
    description: input.description,
    image: input.image,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const result = await categories.insertOne(category);

  return {
    _id: result.insertedId,
    ...category,
  };
}

export async function getActiveCategories() {
  const database = getDatabase();

  return database
    .collection("categories")
    .find({ isActive: true })
    .sort({ name: 1 })
    .toArray();
}

export async function getAllCategories() {
  const database = getDatabase();

  return database
    .collection("categories")
    .find({})
    .sort({ name: 1 })
    .toArray();
}

export async function updateCategory(
  categoryId: string,
  input: UpdateCategoryInput,
) {
  if (!ObjectId.isValid(categoryId)) {
    throw new Error("Invalid category ID");
  }

  const database = getDatabase();
  const categories = database.collection("categories");
  const objectId = new ObjectId(categoryId);

  const existingCategory = await categories.findOne({ _id: objectId });

  if (!existingCategory) {
    throw new Error("Category not found");
  }

  if (input.name) {
    const duplicate = await categories.findOne({
      _id: { $ne: objectId },
      name: { $regex: `^${escapeRegex(input.name)}$`, $options: "i" },
    });

    if (duplicate) {
      throw new Error("Category already exists");
    }
  }

  await categories.updateOne(
    { _id: objectId },
    {
      $set: {
        ...input,
        updatedAt: new Date(),
      },
    },
  );

  return categories.findOne({ _id: objectId });
}

export async function deleteCategory(categoryId: string) {
  if (!ObjectId.isValid(categoryId)) {
    throw new Error("Invalid category ID");
  }

  const database = getDatabase();
  const categories = database.collection("categories");
  const objectId = new ObjectId(categoryId);

  const category = await categories.findOne({ _id: objectId });

  if (!category) {
    throw new Error("Category not found");
  }

  const linkedListing = await database.collection("listings").findOne({
    categoryId: objectId,
  });

  if (linkedListing) {
    throw new Error("Cannot delete a category that has linked listings");
  }

  await categories.deleteOne({ _id: objectId });

  return true;
}
