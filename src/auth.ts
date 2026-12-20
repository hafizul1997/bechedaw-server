
import { betterAuth } from "better-auth";
import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { jwt, admin } from "better-auth/plugins";
import { getDatabase } from "./config/database.js";

export function createAuth() {
  return betterAuth({
    database: mongodbAdapter(getDatabase()),

    baseURL: process.env.BETTER_AUTH_URL || "http://localhost:5000",

    secret: process.env.BETTER_AUTH_SECRET,

    trustedOrigins: [
      process.env.CLIENT_URL || "http://localhost:3000",
    ],

    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
    },

    user: {
      additionalFields: {
        role: {
          type: "string",
          required: false,
          defaultValue: "buyer",
          input: false,
        },
        sellerStatus: {
          type: "string",
          required: false,
          defaultValue: "none",
          input: false,
        },
      },
    },

    plugins: [jwt(), admin()],
  });
}
