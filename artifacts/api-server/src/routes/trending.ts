import { Router, type IRouter } from "express";
import { getTrendingDonations } from "@workspace/db/queries";

const router: IRouter = Router();

router.get("/trending/donations", async (req, res) => {
  try {
    const days = req.query.days ? parseInt(String(req.query.days), 10) : undefined;
    const minAmount = req.query.minAmount ? parseInt(String(req.query.minAmount), 10) : undefined;
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : undefined;

    const donations = await getTrendingDonations({
      days: Number.isFinite(days) ? days : undefined,
      minAmount: Number.isFinite(minAmount) ? minAmount : undefined,
      limit: Number.isFinite(limit) ? Math.min(50, limit!) : undefined,
    });

    res.json({ donations });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

export default router;
