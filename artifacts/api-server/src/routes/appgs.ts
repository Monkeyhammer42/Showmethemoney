import { Router, type IRouter } from "express";
import { getAppgProfilePageData, getAppgAssociatedOrganisations, getAppgLinkedPeopleParliament } from "@workspace/db/queries";
import { fetchParliamentMemberSummary, fetchParliamentMemberActivity } from "../services/parliament-members-api";

const router: IRouter = Router();

router.get("/appgs/:slug", async (req, res) => {
  try {
    const slug = String(req.params.slug ?? "");
    if (!slug) {
      res.status(400).json({ error: "slug is required" });
      return;
    }
    const appg = await getAppgProfilePageData(slug);
    if (!appg) {
      res.status(404).json({ error: "APPG not found" });
      return;
    }
    res.json(appg);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/appgs/:slug/associated-organisations", async (req, res) => {
  try {
    const slug = String(req.params.slug ?? "");
    if (!slug) {
      res.status(400).json({ error: "slug is required" });
      return;
    }

    const result = await getAppgAssociatedOrganisations(slug);
    if (!result) {
      res.status(404).json({ error: "APPG not found" });
      return;
    }

    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/appgs/:slug/parliament", async (req, res) => {
  try {
    const slug = String(req.params.slug ?? "");
    if (!slug) {
      res.status(400).json({ error: "slug is required" });
      return;
    }

    const linked = await getAppgLinkedPeopleParliament(slug);
    if (!linked) {
      res.status(404).json({ error: "APPG not found" });
      return;
    }

    const members = await Promise.all(
      linked.people.slice(0, 8).map(async (p) => {
        const [summary, activity] = await Promise.all([
          fetchParliamentMemberSummary(p.parliamentMemberId),
          fetchParliamentMemberActivity(p.parliamentMemberId, 1),
        ]);
        return {
          personId: p.personId,
          personName: p.personName,
          personSlug: p.personSlug,
          parliamentMemberId: p.parliamentMemberId,
          summary,
          activity: {
            presence: activity.presence,
            votes: activity.votes.slice(0, 3),
            writtenQuestions: activity.writtenQuestions.slice(0, 3),
            contributions: activity.contributions.slice(0, 3),
          },
        };
      }),
    );

    res.json({
      appgId: linked.appgId,
      appgName: linked.appgName,
      configuredCount: members.length,
      members,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

export default router;

