import { ObjectId } from "mongodb";
import { getDatabase } from "../../config/database.js";

export interface CreateCategoryInput {
  name: string;
  description: string;
  image: string;
}

export async function createCategory(input: CreateCategoryInput) {
  const database = getDatabase();
  const categories = database.collection("categories");

  const existingCategory = await categories.findOne({
    name: { $regex: `^${input.name}$`, $options: "i" },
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