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

router.get("/cross-checks/:id", async (req, res) => {
  const f = CHECKS[req.params.id];
  if (!f) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  try {
    res.set("Cache-Control", "public, max-age=300");
    res.json({ data: await f() });
  } catch (err) {
    console.error(`[cross-checks/${req.params.id}]`, err);
    res.status(500).json({ error: "Could not run this check" });
  }
});

export default router;
