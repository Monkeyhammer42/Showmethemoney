import { Router, type IRouter } from "express";
import { getConnections, findChains, resolveConnectionKey,
  getUnlinkedNames, searchConnectionNodes, getTimeline, getCommonLinks, getMapData } from "@workspace/db/queries";

const router: IRouter = Router();
const one = (v: unknown) => (Array.isArray(v) ? v[0] : v) as string | undefined;

/** "person:alex-sobel" or "person:12" → graph key. */
async function keyFrom(ref: string | undefined) {
  if (!ref) return null;
  const i = ref.indexOf(":");
  if (i < 1) return null;
  return resolveConnectionKey(ref.slice(0, i), ref.slice(i + 1));
}

router.get("/connections/search", async (req, res) => {
  try {
    res.json({ results: await searchConnectionNodes(String(one(req.query.q) ?? ""), 10) });
  } catch (err) {
    console.error("[connections/search]", err);
    res.status(500).json({ error: "Search failed" });
  }
});

router.get("/connections/chains", async (req, res) => {
  try {
    const from = await keyFrom(one(req.query.from));
    const to = await keyFrom(one(req.query.to));
    if (!from || !to) {
      res.status(400).json({ error: "from and to must name a person, organisation, APPG or officer, e.g. person:alex-sobel" });
      return;
    }
    const maxSteps = Number(one(req.query.maxSteps) ?? 4);
    const includeInferred = one(req.query.includeInferred) === "true";
    const includeMeetingMatches = one(req.query.includeMeetingMatches) === "true";
    const result = await findChains(from, to, { maxSteps: Number.isFinite(maxSteps) ? maxSteps : 4, includeInferred, includeMeetingMatches });
    res.set("Cache-Control", "public, max-age=300");
    res.json({ from, to, ...result });
  } catch (err) {
    console.error("[connections/chains]", err);
    res.status(500).json({ error: "Could not work out the chains" });
  }
});

router.get("/connections/timeline", async (req, res) => {
  try {
    const key = await keyFrom(one(req.query.key));
    if (!key) {
      res.status(400).json({ error: "key must name a person, organisation or APPG, e.g. person:alex-sobel" });
      return;
    }
    const withRef = one(req.query.with);
    const withKey = withRef ? await keyFrom(withRef) : null;
    if (withRef && !withKey) {
      res.status(404).json({ error: "The second name could not be found" });
      return;
    }
    const result = await getTimeline(key, { withKey });
    if (!result) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.set("Cache-Control", "public, max-age=300");
    res.json(result);
  } catch (err) {
    console.error("[connections/timeline]", err);
    res.status(500).json({ error: "Could not load the timeline" });
  }
});

router.get("/connections/common", async (req, res) => {
  try {
    const refs = String(one(req.query.keys) ?? "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean)
      .slice(0, 4);
    const keys = (await Promise.all(refs.map(keyFrom))).filter((k): k is string => !!k);
    if (keys.length < 2 || keys.length !== refs.length) {
      res.status(400).json({ error: "Give two to four names, e.g. keys=person:alex-sobel,person:tom-tugendhat" });
      return;
    }
    const result = await getCommonLinks(keys);
    if (!result) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.set("Cache-Control", "public, max-age=300");
    res.json(result);
  } catch (err) {
    console.error("[connections/common]", err);
    res.status(500).json({ error: "Could not work out what these names have in common" });
  }
});

router.get("/connections/map", async (req, res) => {
  try {
    const linkRef = one(req.query.link);
    const linkKey = linkRef ? await keyFrom(linkRef) : null;
    if (linkRef && !linkKey) {
      res.status(404).json({ error: "That name could not be found" });
      return;
    }
    res.set("Cache-Control", "public, max-age=300");
    res.json(await getMapData({ linkKey, kind: one(req.query.kind) ?? null }));
  } catch (err) {
    console.error("[connections/map]", err);
    res.status(500).json({ error: "Could not load the map" });
  }
});

router.get("/connections-unlinked/:type/:id", async (req, res) => {
  try {
    const key = await resolveConnectionKey(req.params.type, req.params.id);
    if (!key) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.set("Cache-Control", "public, max-age=300");
    res.json({ data: await getUnlinkedNames(key) });
  } catch (err) {
    console.error("[connections-unlinked]", err);
    res.status(500).json({ error: "Could not load names" });
  }
});

router.get("/connections/:type/:id", async (req, res) => {
  try {
    const key = await resolveConnectionKey(req.params.type, req.params.id);
    if (!key) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const offset = Number(one(req.query.offset) ?? 0);
    const limit = Number(one(req.query.limit) ?? 200);
    const result = await getConnections(key, { offset, limit });
    res.set("Cache-Control", "public, max-age=300");
    res.json(result);
  } catch (err) {
    console.error("[connections]", err);
    res.status(500).json({ error: "Could not load connections" });
  }
});

export default router;
