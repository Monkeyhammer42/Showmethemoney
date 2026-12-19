import { Router, type IRouter } from "express";
import {
  donorsAlsoSuppliers,
  meetingsAndContracts,
  giftsAndMeetings,
  revolvingDoor,
  lateRegistrations,
  aggregatedDonations,
  releaseGaps,
  interestsAndSpeeches,
  getOwnershipGroups,
  crossCheckCount,
  crossCheckUpdate,
} from "@workspace/db/queries";

const router: IRouter = Router();

const CHECKS: Record<string, () => Promise<unknown>> = {
  "donors-suppliers": donorsAlsoSuppliers,
  "meetings-contracts": meetingsAndContracts,
  "gifts-meetings": giftsAndMeetings,
  "revolving-door": revolvingDoor,
  "late-registrations": lateRegistrations,
  "aggregated-donations": aggregatedDonations,
  "release-gaps": releaseGaps,
  "interests-speeches": interestsAndSpeeches,
  "same-owner": getOwnershipGroups,
};

/** One live number per check, for the home page cards. */
router.get("/cross-checks/:id/count", async (req, res) => {
  if (!CHECKS[req.params.id]) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  try {
    const c = await crossCheckCount(req.params.id);
    if (!c) {
      res.status(404).json({ error: "No count for this check" });
      return;
    }
    res.set("Cache-Control", "public, max-age=300");
    res.json({ data: c });
  } catch (err) {
    console.error(`[cross-checks/${req.params.id}/count]`, err);
    res.status(500).json({ error: "Could not count this check" });
  }
});

router.get("/cross-checks/:id", async (req, res) => {
  const f = CHECKS[req.params.id];
  if (!f) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  try {
    res.set("Cache-Control", "public, max-age=300");
    const data = await f();
    // The last update and how matches were made are extras: the check still shows if they fail.
    const update = await crossCheckUpdate(req.params.id, data).catch((e) => {
      console.error(`[cross-checks/${req.params.id}] update`, e);
      return null;
    });
    res.json({ data, update });
  } catch (err) {
    console.error(`[cross-checks/${req.params.id}]`, err);
    res.status(500).json({ error: "Could not run this check" });
  }
});

export default router;
