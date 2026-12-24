
import type { Request, Response, NextFunction } from "express";
import { createRemoteJWKSet, jwtVerify, decodeJwt } from "jose";

let JWKS: ReturnType<typeof createRemoteJWKSet> | undefined;
let JWKS_URL: string | undefined;

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const baseURL = (
      process.env.BETTER_AUTH_URL || "http://localhost:5000"
    ).trim().replace(/\/+$/, "");

    const authorization = req.headers.authorization;

    if (!authorization?.startsWith("Bearer ")) {
      res.status(401).json({
        success: false,
        message: "Authentication required",
      });
      return;
    }

    const token = authorization.slice(7);
    const unverifiedPayload = decodeJwt(token);

    // Diagnostic only: never use decoded claims for authentication.
    console.log("JWT issuer comparison:", {
      expected: JSON.stringify(baseURL),
      actual: JSON.stringify(unverifiedPayload.iss),
      matches: unverifiedPayload.iss === baseURL,
      expectedLength: baseURL.length,
      actualLength:
        typeof unverifiedPayload.iss === "string"
          ? unverifiedPayload.iss.length
          : null,
    });

    const jwksURL = `${baseURL}/api/auth/jwks`;

    if (!JWKS || JWKS_URL !== jwksURL) {
      JWKS = createRemoteJWKSet(new URL(jwksURL));
      JWKS_URL = jwksURL;
    }

    const { payload } = await jwtVerify(token, JWKS, {
      issuer: baseURL,
      audience: baseURL,
      algorithms: ["EdDSA"],
    });

    res.locals.auth = payload;
    next();
  } catch (error) {
    console.error("JWT verification error:", error);

    res.status(401).json({
      success: false,
      message: "Invalid or expired token",
    });
  }
}
