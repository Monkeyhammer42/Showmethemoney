import { Router, type IRouter } from "express";
import {
  listIssueReportsAdmin,
  updateIssueReportAdmin,
  type IssueReportStatus,
} from "@workspace/db/queries";

const router: IRouter = Router();

router.get("/admin/issue-reports", async (req, res) => {
  try {
    const page = Math.max(1, parseInt(String(req.query.page ?? 1), 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? 20), 10) || 20));
    const statusRaw = req.query.status ? String(req.query.status) : undefined;
    const status =
      statusRaw === "open" || statusRaw === "triaged" || statusRaw === "resolved" ? (statusRaw as IssueReportStatus) : undefined;
    const result = await listIssueReportsAdmin({ page, limit, status });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.patch("/admin/issue-reports/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id) || id <= 0) {
      res.status(400).json({ error: "Invalid id" });
      return;
    }
    const body = req.body as { status?: string; adminNotes?: string | null };
    const patch: { status?: IssueReportStatus; adminNotes?: string | null } = {};
    if (body.status === "open" || body.status === "triaged" || body.status === "resolved") {
      patch.status = body.status;
    }
    if (body.adminNotes !== undefined) {
      patch.adminNotes = body.adminNotes === null ? null : String(body.adminNotes);
    }
    const ok = await updateIssueReportAdmin(id, patch);
    if (!ok) {
      res.status(404).json({ error: "Report not found" });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

export default router;
