import { Router, type IRouter } from "express";
import { getOrganisationProfilePageData, getPlanningApplicationsByOrganisationId, getContractsByOrganisation, isOrganisationHighlyConnected } from "@workspace/db/queries";

const router: IRouter = Router();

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

router.get("/organisations/:slug/centrality", async (req, res) => {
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
    const highlyConnected = await isOrganisationHighlyConnected(organisation.id);
    res.json({ highlyConnected });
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

export default router;
