import { Router, type IRouter } from "express";
import { GetPersonBySlugParams } from "@workspace/api-zod";
import {
  getPersonProfilePageData,
  getPersonInsights,
  getPersonCouncilMemberships,
  getPersonCommitteeRoles,
  isPersonHighlyConnected,
  getPersonRoles,
  getPersonCompanyAppointments,
} from "@workspace/db/queries";
import { fetchParliamentMemberSummary, fetchParliamentMemberActivity } from "../services/parliament-members-api";

const router: IRouter = Router();

router.get("/people/:slug/centrality", async (req, res) => {
  try {
    const params = GetPersonBySlugParams.parse(req.params);
    const person = await getPersonProfilePageData(params.slug);
    if (!person) {
      res.status(404).json({ error: "Person not found" });
      return;
    }
    const highlyConnected = await isPersonHighlyConnected(person.id);
    res.json({ highlyConnected });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(400).json({ error: message });
  }
});

/** Roles (posts, committees, party, House) — optional ?from=YYYY-MM-DD&to=YYYY-MM-DD keeps overlapping roles. */
router.get("/people/:slug/roles", async (req, res) => {
  try {
    const params = GetPersonBySlugParams.parse(req.params);
    const isDate = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
    const roles = await getPersonRoles(params.slug, {
      from: isDate(req.query.from) ? String(req.query.from) : undefined,
      to: isDate(req.query.to) ? String(req.query.to) : undefined,
    });
    if (!roles) {
      res.status(404).json({ error: "Person not found" });
      return;
    }
    res.json({ roles });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(400).json({ error: message });
  }
});

/** Companies House appointments with a matching name — inferred unless an admin confirmed them. */
router.get("/people/:slug/company-appointments", async (req, res) => {
  try {
    const params = GetPersonBySlugParams.parse(req.params);
    const person = await getPersonProfilePageData(params.slug);
    if (!person) {
      res.status(404).json({ error: "Person not found" });
      return;
    }
    res.json({ appointments: await getPersonCompanyAppointments(person.id) });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(400).json({ error: message });
  }
});

router.get("/people/:slug/insights", async (req, res) => {
  try {
    const params = GetPersonBySlugParams.parse(req.params);
    const insights = await getPersonInsights(params.slug);
    if (!insights) {
      res.status(404).json({ error: "Person not found" });
      return;
    }
    res.json(insights);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(400).json({ error: message });
  }
});

router.get("/people/:slug/local-memberships", async (req, res) => {
  try {
    const params = GetPersonBySlugParams.parse(req.params);
    const person = await getPersonProfilePageData(params.slug);
    if (!person) {
      res.status(404).json({ error: "Person not found" });
      return;
    }
    const [councils, committees] = await Promise.all([
      getPersonCouncilMemberships(person.id),
      getPersonCommitteeRoles(person.id),
    ]);
    res.json({ councils, committees });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(400).json({ error: message });
  }
});

router.get("/people/:slug/parliament", async (req, res) => {
  try {
    const params = GetPersonBySlugParams.parse(req.params);
    const person = await getPersonProfilePageData(params.slug);
    if (!person) {
      res.status(404).json({ error: "Person not found" });
      return;
    }
    if (person.parliamentMemberId == null) {
      res.json({ configured: false });
      return;
    }
    const house: 1 | 2 =
      person.chamber?.toLowerCase().includes("lords")
        ? 2
        : 1;

    const [summary, activity] = await Promise.all([
      fetchParliamentMemberSummary(person.parliamentMemberId),
      fetchParliamentMemberActivity(person.parliamentMemberId, house),
    ]);
    if (!summary) {
      res.json({
        configured: true,
        parliamentMemberId: person.parliamentMemberId,
        unavailable: true,
        activity,
      });
      return;
    }
    res.json({ configured: true, ...summary, activity });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(400).json({ error: message });
  }
});

router.get("/people/:slug/second-hop", async (req, res) => {
  try {
    const params = GetPersonBySlugParams.parse(req.params);
    const limit = Math.min(Math.max(Number(req.query.limit ?? 4), 1), 12);
    const insights = await getPersonInsights(params.slug);
    if (!insights) {
      res.status(404).json({ error: "Person not found" });
      return;
    }
    const items = insights.topDonors.slice(0, limit).map((d) => ({
      id: d.organisationId,
      name: d.organisationName,
      slug: d.organisationSlug,
      entityType: "organisation" as const,
      amountLabel:
        Number(d.totalAmount) > 0
          ? d.totalAmount
          : d.hasInterest
            ? "Declared interest (no cash total)"
            : d.totalAmount,
      relationLabel: d.relationLabel ?? (d.hasInterest ? "Donations and declared interests" : "Donations"),
    }));
    res.json({ items });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(400).json({ error: message });
  }
});

router.get("/people/:slug", async (req, res) => {
  try {
    const params = GetPersonBySlugParams.parse(req.params);
    const person = await getPersonProfilePageData(params.slug);
    if (!person) {
      res.status(404).json({ error: "Person not found" });
      return;
    }
    // Return raw to preserve enriched record amounts (parse can strip them)
    res.json(person);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(400).json({ error: message });
  }
});

export default router;
