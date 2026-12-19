
import { ObjectId } from "mongodb";
import { getDatabase } from "../../config/database.js";
import { getGeminiClient, GEMINI_MODEL } from "../../config/gemini.js";

export interface GenerateDescriptionInput {
  title: string;
  categoryId: string;
  condition: "new" | "like-new" | "used" | "refurbished";
}

export async function generateListingDescription(
  input: GenerateDescriptionInput
): Promise<string> {
  if (!ObjectId.isValid(input.categoryId)) {
    throw new Error("Invalid category ID");
  }

  const database = getDatabase();

  const category = await database.collection("categories").findOne({
    _id: new ObjectId(input.categoryId),
    isActive: true,
  });

  if (!category) {
    throw new Error("Category not found or inactive");
  }

  const ai = getGeminiClient();

  const prompt = `
You are a professional e-commerce product copywriter.

Write a complete product description for this marketplace listing.

Product title: ${input.title}
Category: ${category.name}
Condition: ${input.condition}

STRICT REQUIREMENTS:
- Write between 80 and 120 words.
- Use 3 short paragraphs.
- Explain the product naturally and professionally.
- Mention the supplied condition.
- Make the description attractive to potential buyers.
- Do not invent specifications, features, warranty or accessories.
- Never make unsupported claims.
- Do not repeat the product title unnecessarily.
- Return ONLY the description.
- A single sentence is not acceptable.
`;

  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: prompt,
    config: {
      temperature: 0.7,
      maxOutputTokens: 500,
    },
  });

 const description = response.text?.trim();

if (!description) {
  throw new Error("AI could not generate a description");
}

const wordCount = description.split(/\s+/).length;

if (wordCount < 80 || wordCount > 150) {
  throw new Error("AI generated an invalid description length");
}

return description;
}