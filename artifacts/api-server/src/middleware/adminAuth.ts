import { timingSafeEqual, randomBytes } from "node:crypto";
import type { RequestHandler } from "express";

function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    timingSafeEqual(randomBytes(32), randomBytes(32));
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

/** Requires Authorization: Bearer <ADMIN_API_KEY>. Set ADMIN_API_KEY in production. */
export const adminAuthMiddleware: RequestHandler = (req, res, next) => {
  const expected = process.env.ADMIN_API_KEY?.trim();
  if (!expected) {
    res.status(503).json({
      error: "Admin is not configured. Set the ADMIN_API_KEY environment variable on the API server.",
    });
    return;
  }

  const auth = req.headers.authorization;
  const token = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token || !safeEqualString(token, expected)) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  next();
};
