
import type { Request, Response, NextFunction } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";

// Initialize JWKS lazily, after dotenv has loaded.
let JWKS: ReturnType<typeof createRemoteJWKSet> | undefined;

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const baseURL = (
      process.env.BETTER_AUTH_URL || "http://localhost:5000"
    ).replace(/\/+$/, "");

    if (!JWKS) {
      JWKS = createRemoteJWKSet(
        new URL(`${baseURL}/api/auth/jwks`)
      );
    }

    const authorization = req.headers.authorization;

    if (!authorization?.startsWith("Bearer ")) {
      res.status(401).json({
        success: false,
        message: "Authentication required",
      });
      return;
    }

    const token = authorization.slice(7);

    const { payload } = await jwtVerify(token, JWKS, {
      issuer: baseURL,
      audience: baseURL,
      algorithms: ["EdDSA"],
    });

    res.locals.auth = payload;
    next();
  } catch (error) {
    console.error(
      "Expected JWT issuer:",
      process.env.BETTER_AUTH_URL || "http://localhost:5000"
    );
    console.error("JWT verification error:", error);

    res.status(401).json({
      success: false,
      message: "Invalid or expired token",
    });
  }
}
