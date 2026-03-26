import { Router, type IRouter } from "express";
import { getOrganisationAbsenceSignals } from "@workspace/db/queries";

const router: IRouter = Router();

router.get("/patterns/org/:id", async (req, res) => {
  try {
    const idRaw = req.params.id;
    const organisationId = parseInt(Array.isArray(idRaw) ? idRaw[0] : idRaw, 10);
    if (!Number.isFinite(organisationId) || organisationId <= 0) {
      res.status(400).json({ error: "organisation id is required" });
      return;
    }

    const recordTypeRaw = req.query.recordType;
    const recordType = Array.isArray(recordTypeRaw) ? recordTypeRaw[0] : recordTypeRaw;
    const safeRecordType = typeof recordType === "string" && recordType.length > 0 ? recordType : "donation";

    const missingLimitRaw = req.query.limit;
    const limitStr = Array.isArray(missingLimitRaw) ? missingLimitRaw[0] : missingLimitRaw;
    const missingLimit =
      typeof limitStr === "string" && limitStr.length > 0 ? parseInt(limitStr, 10) : NaN;

    const result = await getOrganisationAbsenceSignals({
      organisationId,
      recordType: safeRecordType,
      missingLimit: Number.isFinite(missingLimit) && missingLimit > 0 ? missingLimit : 10,
    });

    if (!result) {
      res.status(404).json({ error: "Organisation not found" });
      return;
    }

    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

export default router;

