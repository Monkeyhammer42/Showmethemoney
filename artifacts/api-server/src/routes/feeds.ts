/**
 * News feeds (Atom) so people can follow a profile in any feed reader, with no sign-up:
 *   GET /api/feeds/person/:slug   (also organisation, appg)
 *   GET /api/feeds/watchlist?items=person:12,organisation:5   (up to 50 profiles)
 * Each entry is a published record newly added to the site about that profile.
 */
import { Router, type IRouter, type Request } from "express";
import { pool } from "@workspace/db";

const router: IRouter = Router();
const COLS: Record<string, string[]> = {
  person: ["person_id"],
  organisation: ["organisation_id", "recipient_organisation_id"],
  appg: ["appg_id"],
};
const TABLE: Record<string, string> = { person: "people", organisation: "organisations", appg: "appgs" };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function origin(req: Request) {
  const proto = String(req.headers["x-forwarded-proto"] ?? req.protocol).split(",")[0];
  return `${proto}://${req.get("host")}`;
}

type Ref = { type: string; id: number; name: string; slug: string };

async function resolve(type: string, idOrSlug: string): Promise<Ref | null> {
  const table = TABLE[type];
  if (!table) return null;
  const isId = /^\d+$/.test(idOrSlug);
  const { rows } = await pool.query(`select id, name, slug from ${table} where ${isId ? "id = $1::int" : "slug = $1"} limit 1`, [idOrSlug]);
  return rows[0] ? { type, ...rows[0] } : null;
}

async function entriesFor(refs: Ref[]) {
  const conds: string[] = [];
  const params: number[] = [];
  for (const r of refs) {
    for (const c of COLS[r.type]) {
      params.push(r.id);
      conds.push(`r.${c} = $${params.length}`);
    }
  }
  if (!conds.length) return [];
  const { rows } = await pool.query(
    `select r.id, r.title, r.summary, r.date, r.created_at, r.record_type::text as record_type, s.name as source_name
       from records r left join sources s on s.id = r.source_id
      where r.review_status in ('auto_ingested','human_checked','corrected') and (${conds.join(" or ")})
      order by r.created_at desc, r.id desc limit 50`,
    params,
  );
  return rows;
}

function atom(req: Request, title: string, selfPath: string, alternate: string, rows: any[]) {
  const base = origin(req);
  const updated = rows[0]?.created_at ? new Date(rows[0].created_at).toISOString() : new Date().toISOString();
  const items = rows
    .map((r) => {
      const link = `${base}/records/${r.id}`;
      const when = r.date ? ` Occurred on ${new Date(r.date).toISOString().slice(0, 10)}.` : "";
      const summary = `${r.summary ?? ""}${when} Source: ${r.source_name ?? "unknown"}. A record shows that something was declared or published; it does not suggest wrongdoing.`;
      return `<entry><id>${link}</id><title>${esc(r.title ?? `Record ${r.id}`)}</title><link href="${link}"/><updated>${new Date(r.created_at).toISOString()}</updated><summary>${esc(summary.trim())}</summary></entry>`;
    })
    .join("");
  return `<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom"><id>${base}${selfPath}</id><title>${esc(title)}</title><subtitle>New public records on the UK Political Interests Tracker. Not a government website.</subtitle><link rel="self" href="${base}${selfPath}"/><link href="${base}${alternate}"/><updated>${updated}</updated>${items}</feed>`;
}

router.get("/feeds/watchlist", async (req, res) => {
  try {
    const items = String(req.query.items ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 50);
    const refs = (await Promise.all(items.map((it) => {
      const [t, id] = it.split(":");
      return resolve(t, id ?? "");
    }))).filter((r): r is Ref => !!r);
    if (!refs.length) {
      res.status(400).json({ error: "Give items like person:12,organisation:5" });
      return;
    }
    const rows = await entriesFor(refs);
    res.type("application/atom+xml").set("Cache-Control", "public, max-age=900");
    res.send(atom(req, `Watchlist: ${refs.map((r) => r.name).slice(0, 5).join(", ")}${refs.length > 5 ? " and more" : ""}`, req.originalUrl, "/my-watchlist", rows));
  } catch (err) {
    console.error("[feeds/watchlist]", err);
    res.status(500).json({ error: "Could not build the feed" });
  }
});

router.get("/feeds/:type/:id", async (req, res) => {
  try {
    const ref = await resolve(req.params.type, req.params.id);
    if (!ref) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const rows = await entriesFor([ref]);
    res.type("application/atom+xml").set("Cache-Control", "public, max-age=900");
    res.send(atom(req, `${ref.name}: new records`, req.originalUrl, `/${ref.type}/${ref.slug}`, rows));
  } catch (err) {
    console.error("[feeds]", err);
    res.status(500).json({ error: "Could not build the feed" });
  }
});

export default router;
