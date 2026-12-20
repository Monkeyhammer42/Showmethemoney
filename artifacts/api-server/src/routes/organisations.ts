import { Router, type IRouter } from "express";
import {
  getOrganisationProfilePageData,
  getOrganisationSlugByCompaniesHouseId,
  getPlanningApplicationsByOrganisationId,
  getContractsByOrganisation,
  keptOrganisationSlug,
  getOrganisationIdBySlug,
  getCombinedPages,
  listDuplicateChecks,
} from "@workspace/db/queries";
import { fetchParliamentMemberSummary, fetchParliamentMemberActivity } from "../services/parliament-members-api";

const router: IRouter = Router();

router.get("/organisations/lookup/by-company-number/:companyNumber", async (req, res) => {
  try {
    const companyNumber = req.params.companyNumber as string;
    if (!companyNumber?.trim()) {
      res.status(400).json({ error: "Company number is required" });
      return;
    }
    const slug = await getOrganisationSlugByCompaniesHouseId(companyNumber);
    if (!slug) {
      res.status(404).json({ error: "No organisation linked to this company number" });
      return;
    }
    res.json({ slug });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/organisations/:slug/second-hop", async (req, res) => {
  try {
    const slug = req.params.slug as string;
    const limit = Math.min(Math.max(Number(req.query.limit ?? 4), 1), 12);
    if (!slug) {
      res.status(400).json({ error: "Slug is required" });
      return;
    }
    const organisation = await getOrganisationProfilePageData(slug);
    if (!organisation) {
      res.status(404).json({ error: "Organisation not found" });
      return;
    }
    const recipients = organisation.donationInsights?.topRecipients ?? [];
    const items = recipients.slice(0, limit).map((r) => ({
      id: r.personId,
      name: r.personName,
      slug: r.personSlug,
      entityType: "person" as const,
      amountLabel: r.totalAmount,
      relationLabel: r.relationLabel ?? (r.hasInterest ? "Donations and declared interests" : "Donations"),
    }));
    res.json({ items });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});


router.get("/organisations/:slug/contracts", async (req, res) => {
  try {
    const slug = req.params.slug as string;
    if (!slug) {
      res.status(400).json({ error: "Slug is required" });
      return;
    }
    const organisation = await getOrganisationProfilePageData(slug);
    if (!organisation) {
      res.status(404).json({ error: "Organisation not found" });
      return;
    }
    const contracts = await getContractsByOrganisation(organisation.id);
    res.json({ contracts });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/organisations/:slug/planning", async (req, res) => {
  try {
    const slug = req.params.slug as string;
    if (!slug) {
      res.status(400).json({ error: "Slug is required" });
      return;
    }
    const organisation = await getOrganisationProfilePageData(slug);
    if (!organisation) {
      res.status(404).json({ error: "Organisation not found" });
      return;
    }
    const applications = await getPlanningApplicationsByOrganisationId(organisation.id);
    res.json({ organisation: { slug: organisation.slug, name: organisation.name }, applications });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

router.get("/organisations/:slug/parliament", async (req, res) => {
  try {
    const slug = req.params.slug as string;
    if (!slug) {
      res.status(400).json({ error: "Slug is required" });
      return;
    }
    const organisation = await getOrganisationProfilePageData(slug);
    if (!organisation) {
      res.status(404).json({ error: "Organisation not found" });
      return;
    }

    const linkedMembers = (organisation.donationInsights?.topRecipients ?? [])
      .filter((r) => r.parliamentMemberId != null)
      .slice(0, 6);

    if (linkedMembers.length === 0) {
      res.json({ configuredCount: 0, members: [] });
      return;
    }

    const members = await Promise.all(
      linkedMembers.map(async (m) => {
        const memberId = m.parliamentMemberId!;
        const [summary, activity] = await Promise.all([
          fetchParliamentMemberSummary(memberId),
          fetchParliamentMemberActivity(memberId, 1),
        ]);
        return {
          personId: m.personId,
          personName: m.personName,
          personSlug: m.personSlug,
          parliamentMemberId: memberId,
          summary,
          activity: {
            presence: activity.presence,
            votes: activity.votes.slice(0, 3),
            writtenQuestions: activity.writtenQuestions.slice(0, 3),
            contributions: activity.contributions.slice(0, 3),
            edms: activity.edms.slice(0, 2),
          },
        };
      }),
    );

    res.json({ configuredCount: members.length, members });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

/** Pages folded into this one, with why (same Companies House number, or same name). */
router.get("/organisations/:slug/combined", async (req, res) => {
  try {
    const slug = await keptOrganisationSlug(String(req.params.slug));
    if (!slug) {
      res.status(404).json({ error: "Organisation not found" });
      return;
    }
    const o = (await getOrganisationIdBySlug(slug))!;
    res.json({ slug, pages: await getCombinedPages(o) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Unknown error" });
  }
});

router.get("/organisations/:slug", async (req, res) => {
  try {
    const slug = req.params.slug as string;
    if (!slug) {
      res.status(400).json({ error: "Slug is required" });
      return;
    }
    const organisation = await getOrganisationProfilePageData(slug);
    if (!organisation) {
      res.status(404).json({ error: "Organisation not found" });
      return;
    }
    res.json(organisation);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

/** What the duplicate checker decided about each pair of pages it looked at, with its reasons. */
router.get("/duplicate-checks", async (req, res) => {
  try {
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
    const decision = str(req.query.decision);
    const entityType = str(req.query.type);
    res.json(
      await listDuplicateChecks({
        decision: decision && ["same", "different", "unsure", "grouped"].includes(decision) ? decision : undefined,
        entityType: entityType && ["person", "organisation"].includes(entityType) ? entityType : undefined,
        q: str(req.query.q)?.slice(0, 100),
        limit: Number(req.query.limit ?? 50),
        offset: Number(req.query.offset ?? 0),
      }),
    );
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : "Unknown error" });
  }
});

export default router;
