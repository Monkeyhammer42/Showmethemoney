import { Router, type IRouter } from "express";
import { setPersonAdminFlagged, setOrganisationAdminFlagged, setAppgAdminFlagged } from "@workspace/db/queries";

const router: IRouter = Router();

router.patch("/admin/people/:id/admin-flag", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const flagged = Boolean((req.body as { adminFlagged?: boolean })?.adminFlagged);
    if (!Number.isFinite(id) || id <= 0) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const ok = await setPersonAdminFlagged(id, flagged);
    if (!ok) {
      res.status(404).json({ error: "Person not found" });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.patch("/admin/organisations/:id/admin-flag", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const flagged = Boolean((req.body as { adminFlagged?: boolean })?.adminFlagged);
    if (!Number.isFinite(id) || id <= 0) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const ok = await setOrganisationAdminFlagged(id, flagged);
    if (!ok) {
      res.status(404).json({ error: "Organisation not found" });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.patch("/admin/appgs/:id/admin-flag", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const flagged = Boolean((req.body as { adminFlagged?: boolean })?.adminFlagged);
    if (!Number.isFinite(id) || id <= 0) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const ok = await setAppgAdminFlagged(id, flagged);
    if (!ok) {
      res.status(404).json({ error: "APPG not found" });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

export default router;
