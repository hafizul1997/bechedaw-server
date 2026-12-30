
import type { Request, Response, NextFunction } from "express";
import { getDatabase } from "../config/database.js";

type UserRole = "buyer" | "user" | "seller" | "admin";

export function requireRole(...allowedRoles: UserRole[]) {
  return async (
    _req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const auth = res.locals.auth;

      if (!auth || typeof auth.email !== "string") {
        res.status(401).json({
          success: false,
          message: "Authentication required",
        });
        return;
      }

      const database = getDatabase();

      const user = await database.collection("user").findOne(
        { email: auth.email },
        {
          projection: {
            role: 1,
            sellerStatus: 1,
            banned: 1,
            banExpires: 1,
          },
        }
      );

      if (!user) {
        res.status(401).json({
          success: false,
          message: "User not found",
        });
        return;
      }

      const banExpiresAt =
        user.banExpires == null ? null : new Date(user.banExpires).getTime();

      if (
        user.banned === true &&
        (banExpiresAt === null ||
          !Number.isFinite(banExpiresAt) ||
          banExpiresAt > Date.now())
      ) {
        res.status(403).json({
          success: false,
          message: "Your account is banned",
        });
        return;
      }
     const storedRole = user.role;

if (
  storedRole !== "buyer" &&
  storedRole !== "user" &&
  storedRole !== "seller" &&
  storedRole !== "admin"
) {
  res.status(403).json({
    success: false,
    message: "Invalid user role",
  });
  return;
}

const role = storedRole as UserRole;

      const isBuyerRole = role === "buyer" || role === "user";
      const hasBuyerAccess = allowedRoles.some(
        (allowedRole) =>
          allowedRole === "buyer" || allowedRole === "user"
      );

      const isAllowed =
        (isBuyerRole && hasBuyerAccess) ||
        allowedRoles.includes(role);

      if (!isAllowed) {
        res.status(403).json({
          success: false,
          message: "You do not have permission to access this resource",
        });
        return;
      }

      if (role === "seller" && user.sellerStatus !== "approved") {
        res.status(403).json({
          success: false,
          message: "Your seller account is not approved",
        });
        return;
      }

      res.locals.currentUser = {
        id: auth.sub,
        email: auth.email,
        role,
        sellerStatus: user.sellerStatus,
      };

      next();
    } catch (error) {
      console.error("Role verification failed:", error);

      res.status(500).json({
        success: false,
        message: "Role verification failed",
      });
    }
  };
}
