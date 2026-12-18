import { Router, type IRouter, type Request } from "express";
import {
  getPersonEvents,
  getOrganisationEvents,
  getPersonExportRows,
  getOrganisationExportRows,
  exportRowsToCsv,
  getWhatsNew,
  getPersonByParliamentId,
  getDataFreshness,
  getImportStatus,
} from "@workspace/db/queries";

/**
 * Timeline events, spreadsheet downloads, "what's new", data freshness,
 * postcode → MP lookup and the admin Imports page.
 */
const router: IRouter = Router();

const SLUG_RE = /^[a-z0-9-]{1,200}$/;
const isDate = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

function rangeFromQuery(req: Request) {
  return {
    from: isDate(req.query.from) ? String(req.query.from) : undefined,
    to: isDate(req.query.to) ? String(req.query.to) : undefined,
  };
}

function siteOrigin(req: Request): string {
  const configured = process.env.PUBLIC_SITE_URL?.replace(/\/+$/, "");
  if (configured) return configured;
  const proto = (req.headers["x-forwarded-proto"] as string | undefined)?.split(",")[0] ?? req.protocol;
  return `${proto}://${req.get("host")}`;
}

function csvFileName(name: string): string {
  const safe = name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "export";
  return `${safe}-records-${new Date().toISOString().slice(0, 10)}.csv`;
}

router.get("/people/:slug/events", async (req, res) => {
  const slug = String(req.params.slug);
  if (!SLUG_RE.test(slug)) return void res.status(400).json({ error: "Invalid slug" });
  try {
    const events = await getPersonEvents(slug, rangeFromQuery(req));
    if (!events) return void res.status(404).json({ error: "Person not found" });
    res.json({ events });
  } catch (err) {
    req.log?.error({ err }, "person events failed");
    res.status(500).json({ error: "Could not load events" });
  }
});

router.get("/organisations/:slug/events", async (req, res) => {
  const slug = String(req.params.slug);
  if (!SLUG_RE.test(slug)) return void res.status(400).json({ error: "Invalid slug" });
  try {
    const events = await getOrganisationEvents(slug, rangeFromQuery(req));
    if (!events) return void res.status(404).json({ error: "Organisation not found" });
    res.json({ events });
  } catch (err) {
    req.log?.error({ err }, "organisation events failed");
    res.status(500).json({ error: "Could not load events" });
  }
});

router.get("/people/:slug/records.csv", async (req, res) => {
  const slug = String(req.params.slug);
  if (!SLUG_RE.test(slug)) return void res.status(400).send("Invalid slug");
  try {
    const data = await getPersonExportRows(slug);
    if (!data) return void res.status(404).send("Person not found");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${csvFileName(data.name)}"`);
    res.send(exportRowsToCsv(data.rows, siteOrigin(req)));
  } catch (err) {
    req.log?.error({ err }, "person csv failed");
    res.status(500).send("Could not build the download");
  }
});

router.get("/organisations/:slug/records.csv", async (req, res) => {
  const slug = String(req.params.slug);
  if (!SLUG_RE.test(slug)) return void res.status(400).send("Invalid slug");
  try {
    const data = await getOrganisationExportRows(slug);
    if (!data) return void res.status(404).send("Organisation not found");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${csvFileName(data.name)}"`);
    res.send(exportRowsToCsv(data.rows, siteOrigin(req)));
  } catch (err) {
    req.log?.error({ err }, "organisation csv failed");
    res.status(500).send("Could not build the download");
  }
});

router.get("/whats-new", async (req, res) => {
  const days = Number(req.query.days ?? 7);
  const page = Math.max(1, Math.floor(Number(req.query.page ?? 1)) || 1);
  const recordType = typeof req.query.recordType === "string" && /^[a-z_]{1,40}$/.test(req.query.recordType)
    ? req.query.recordType
    : undefined;
  try {
    res.json(await getWhatsNew({ days: Number.isFinite(days) ? days : 7, recordType, page, limit: 50 }));
  } catch (err) {
    req.log?.error({ err }, "whats-new failed");
    res.status(500).json({ error: "Could not load recent records" });
  }
});

router.get("/data-freshness", async (req, res) => {
  try {
    res.setHeader("Cache-Control", "public, max-age=300");
    res.json({ sources: await getDataFreshness() });
  } catch (err) {
    req.log?.error({ err }, "data-freshness failed");
    res.status(500).json({ error: "Could not load data freshness" });
  }
});

/** UK postcode shape (loose): outward code + inward code. */
const POSTCODE_RE = /^[A-Z]{1,2}[0-9][A-Z0-9]?\s?[0-9][A-Z]{2}$/;

/**
 * Postcode → current MP, via UK Parliament's public constituency search.
 * The postcode is passed on to Parliament's service and is not stored or logged here.
 */
router.get("/postcode-lookup", async (req, res) => {
  const raw = typeof req.query.postcode === "string" ? req.query.postcode : "";
  const postcode = raw.toUpperCase().replace(/\s+/g, " ").trim();
  if (!POSTCODE_RE.test(postcode)) {
    return void res.status(400).json({ error: "Enter a full UK postcode, like SW1A 2AA" });
  }
  try {
    const url = `https://members-api.parliament.uk/api/Location/Constituency/Search?searchText=${encodeURIComponent(postcode)}&skip=0&take=5`;
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 10000);
    const r = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
    clearTimeout(t);
    if (!r.ok) return void res.status(502).json({ error: "The UK Parliament lookup service did not respond. Try again later." });
    const body = (await r.json()) as {
      items?: Array<{
        value?: {
          id?: number;
          name?: string;
          currentRepresentation?: { member?: { value?: { id?: number; nameDisplayAs?: string; latestParty?: { name?: string } } } };
        };
      }>;
    };
    const results = [];
    for (const item of body.items ?? []) {
      const c = item.value;
      if (!c?.name) continue;
      const m = c.currentRepresentation?.member?.value;
      const profile = m?.id ? await getPersonByParliamentId(m.id) : null;
      results.push({
        constituency: c.name,
        constituencyUrl: c.id ? `https://members.parliament.uk/constituency/${c.id}/overview` : null,
        memberName: m?.nameDisplayAs ?? null,
        party: m?.latestParty?.name ?? null,
        parliamentMemberId: m?.id ?? null,
        parliamentUrl: m?.id ? `https://members.parliament.uk/member/${m.id}/contact` : null,
        profileSlug: profile?.slug ?? null,
      });
    }
    res.setHeader("Cache-Control", "no-store");
    res.json({ results });
  } catch {
    res.status(502).json({ error: "The UK Parliament lookup service did not respond. Try again later." });
  }
});

/** Admin: import history and per-source status. (Protected by the /admin auth middleware.) */
router.get("/admin/imports", async (req, res) => {
  try {
    res.json(await getImportStatus());
  } catch (err) {
    req.log?.error({ err }, "admin imports failed");
    res.status(500).json({ error: "Could not load import status" });
  }
});

export default router;
