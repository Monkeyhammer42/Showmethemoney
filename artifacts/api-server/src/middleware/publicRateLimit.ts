import type { RequestHandler } from "express";

const buckets = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 15;

function clientKey(req: Parameters<RequestHandler>[0]): string {
  const xf = req.headers["x-forwarded-for"];
  const ip =
    typeof xf === "string"
      ? xf.split(",")[0]?.trim()
      : Array.isArray(xf)
        ? xf[0]?.trim()
        : req.socket.remoteAddress ?? "unknown";
  return ip || "unknown";
}

/** Simple in-memory rate limit for unauthenticated public POSTs. */
export const publicIssueReportRateLimit: RequestHandler = (req, res, next) => {
  const key = clientKey(req);
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || now > b.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
    next();
    return;
  }
  if (b.count >= MAX_PER_WINDOW) {
    res.status(429).json({ error: "Too many submissions. Please try again in a minute." });
    return;
  }
  b.count += 1;
  next();
};
