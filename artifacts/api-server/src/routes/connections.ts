import { Router, type IRouter } from "express";
import { getConnections, findChains, resolveConnectionKey, searchConnectionNodes } from "@workspace/db/queries";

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
    const result = await findChains(from, to, { maxSteps: Number.isFinite(maxSteps) ? maxSteps : 4, includeInferred });
    res.set("Cache-Control", "public, max-age=300");
    res.json({ from, to, ...result });
  } catch (err) {
    console.error("[connections/chains]", err);
    res.status(500).json({ error: "Could not work out the chains" });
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
