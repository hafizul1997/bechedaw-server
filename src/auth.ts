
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
      process.env.CLIENT_URL,
      "http://localhost:3000",
    ].filter((origin): origin is string => Boolean(origin)),

    advanced: {
      defaultCookieAttributes: {
        sameSite:
          process.env.NODE_ENV === "production" ? "none" : "lax",
        secure: process.env.NODE_ENV === "production",
        httpOnly: true,
      },
    },

    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
    },

    user: {
      additionalFields: {
        accountType: {
          type: "string",
          required: false,
          defaultValue: "buyer",
          input: true,
        },

        sellerStatus: {
          type: "string",
          required: false,
          defaultValue: "none",
          input: false,
        },
      },
    },

    databaseHooks: {
      user: {
        create: {
          before: async (_user, context) => {
            const body = context?.body;

            const accountType =
              body &&
              typeof body === "object" &&
              "accountType" in body
                ? body.accountType
                : undefined;

            if (accountType === "seller") {
              return {
                data: {
                  role: "seller",
                  accountType: "seller",
                  sellerStatus: "pending",
                },
              };
            }

            return {
              data: {
                role: "user",
                accountType: "buyer",
                sellerStatus: "none",
              },
            };
          },
        },
      },
    },

    plugins: [jwt(), admin()],
  });
}
