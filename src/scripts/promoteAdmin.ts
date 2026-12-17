
import "dotenv/config";
import { connectDatabase, getDatabase, client } from "../config/database.js";

async function promoteAdmin() {
  try {
    await connectDatabase();

    const result = await getDatabase()
      .collection("user")
      .updateOne(
        { email: "admin.test@example.com" },
        {
          $set: {
            role: "admin",
            sellerStatus: "none",
          },
        }
      );

    console.log("Matched users:", result.matchedCount);
    console.log("Updated users:", result.modifiedCount);

    if (result.matchedCount === 0) {
      throw new Error("Admin account not found");
    }

    console.log("Admin role assigned successfully");
  } catch (error) {
    console.error("Admin promotion failed:", error);
    process.exitCode = 1;
  } finally {
    await client.close();
  }
}

promoteAdmin();
