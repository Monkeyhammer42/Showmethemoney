import { timingSafeEqual, randomBytes } from "node:crypto";
import { Router, type IRouter } from "express";

const router: IRouter = Router();

function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    timingSafeEqual(randomBytes(32), randomBytes(32));
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

/** Validates password against ADMIN_API_KEY (same value used as Bearer token for other admin routes). */
router.post("/admin/auth/login", (req, res) => {
  const expected = process.env.ADMIN_API_KEY?.trim();
  if (!expected) {
    res.status(503).json({
      error: "Admin is not configured. Set the ADMIN_API_KEY environment variable on the API server.",
    });
    return;
  }

  const body = req.body as { password?: string };
  const password = typeof body.password === "string" ? body.password : "";
  if (!password || !safeEqualString(password, expected)) {
    res.status(401).json({ error: "Invalid credentials" });
    return;
  }

  res.json({ ok: true });
});

export default router;
