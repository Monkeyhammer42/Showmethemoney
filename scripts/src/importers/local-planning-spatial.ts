import { and, eq } from "drizzle-orm";
import { createIngestionRun, updateIngestionRunStatus } from "@workspace/db/queries";
import { councils, planningApplications } from "@workspace/db";
import { db } from "@workspace/db/ingestion/pipeline";
import { getOrCreateSource, fetchAndStoreRaw, pool } from "../pipeline.js";

const PLANNING_ENDPOINT_BASE =
  "https://www.planning.data.gov.uk/entity.json?dataset=planning-application&limit=500";
const LPA_ENDPOINT_BASE =
  "https://www.planning.data.gov.uk/entity.json?dataset=local-planning-authority&limit=500";

// Interpreted as "max planning apps with parseable point geometry to process".
// If env overrides aren't set, we default to unbounded ingestion (scan until API pagination ends).
const MAX_PLANNING_APPS = process.env.LOCAL_PLANNING_MAX_APPS
  ? Number(process.env.LOCAL_PLANNING_MAX_APPS)
  : Number.POSITIVE_INFINITY;
const PLANNING_SCAN_CAP = process.env.LOCAL_PLANNING_SCAN_CAP
  ? Number(process.env.LOCAL_PLANNING_SCAN_CAP)
  : Number.POSITIVE_INFINITY;

type LonLat = { lon: number; lat: number };

type PlanningEntity = {
  entity?: number;
  reference?: string;
  description?: string;
  name?: string;
  "decision-date"?: string;
  "address-text"?: string;
  point?: string;
  geometry?: string;
};

type LpaEntity = {
  entity?: number;
  reference?: string;
  name?: string;
  geometry?: string;
};

type EntityResponse<T> = {
  entities?: T[];
  links?: { next?: string };
};

function parseDateOrNull(value: string | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function toPgDateString(d: Date | null): string | null {
  if (!d || Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function parseWktPoint(wkt: string | undefined): LonLat | null {
  if (!wkt) return null;
  const s = wkt.trim();
  // Expected: POINT (<lon> <lat>)
  const m = s.match(/POINT\s*\(\s*([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)\s*\)/i);
  if (!m) return null;
  return { lon: Number(m[1]), lat: Number(m[2]) };
}

type PolygonRing = LonLat[];
type Polygon = PolygonRing[];

function parseRingPoints(ringText: string): PolygonRing {
  // ringText is like: "-1.1 54.8, -1.2 54.81, ..."
  const parts = ringText
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const pts: PolygonRing = [];
  for (const part of parts) {
    const xy = part.split(/\s+/).filter(Boolean);
    if (xy.length < 2) continue;
    const lon = Number(xy[0]);
    const lat = Number(xy[1]);
    if (Number.isFinite(lon) && Number.isFinite(lat)) pts.push({ lon, lat });
  }
  return pts;
}

function parseWktMultiPolygon(wkt: string | undefined): Polygon[] {
  if (!wkt) return [];
  const s = wkt.trim();
  if (!s.toUpperCase().startsWith("MULTIPOLYGON")) return [];

  const startIdx = s.indexOf("(");
  if (startIdx < 0) return [];

  let depth = 0;
  let ringStart: number | null = null;
  let currentPolyRings: PolygonRing[] | null = null;
  const polygons: Polygon[] = [];

  for (let i = startIdx; i < s.length; i++) {
    const ch = s[i];
    if (ch === "(") {
      depth++;
      if (depth === 2) {
        currentPolyRings = [];
      } else if (depth === 3) {
        ringStart = i + 1;
      }
    } else if (ch === ")") {
      if (depth === 3 && ringStart != null) {
        const ringText = s.slice(ringStart, i).trim();
        const ring = parseRingPoints(ringText);
        if (currentPolyRings && ring.length > 0) currentPolyRings.push(ring);
        ringStart = null;
      } else if (depth === 2) {
        if (currentPolyRings && currentPolyRings.length > 0) polygons.push(currentPolyRings);
        currentPolyRings = null;
      }
      depth--;
    }
  }

  return polygons;
}

function pointInRing(p: LonLat, ring: PolygonRing): boolean {
  // Ray casting algorithm.
  const x = p.lon;
  const y = p.lat;
  let inside = false;

  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].lon;
    const yi = ring[i].lat;
    const xj = ring[j].lon;
    const yj = ring[j].lat;

    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }

  return inside;
}

function pointInPolygon(p: LonLat, polygon: Polygon): boolean {
  if (polygon.length === 0) return false;
  const outer = polygon[0];
  const holes = polygon.slice(1);
  if (!pointInRing(p, outer)) return false;
  for (const hole of holes) {
    if (pointInRing(p, hole)) return false;
  }
  return true;
}

type LpaShape = {
  reference: string;
  councilId: number;
  polygons: Polygon[];
  bbox: { minLon: number; maxLon: number; minLat: number; maxLat: number };
};

function computeBbox(polygons: Polygon[]): LpaShape["bbox"] {
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const poly of polygons) {
    for (const ring of poly) {
      for (const pt of ring) {
        minLon = Math.min(minLon, pt.lon);
        maxLon = Math.max(maxLon, pt.lon);
        minLat = Math.min(minLat, pt.lat);
        maxLat = Math.max(maxLat, pt.lat);
      }
    }
  }
  return { minLon, maxLon, minLat, maxLat };
}

function inBbox(p: LonLat, bbox: LpaShape["bbox"]): boolean {
  return p.lon >= bbox.minLon && p.lon <= bbox.maxLon && p.lat >= bbox.minLat && p.lat <= bbox.maxLat;
}

async function fetchAllEntities<T>(url: string, maxCount: number): Promise<T[]> {
  const out: T[] = [];
  let nextUrl: string | undefined = url;

  while (nextUrl && out.length < maxCount) {
    const response = await fetch(nextUrl, {
      headers: {
        Accept: "application/json",
        "User-Agent": "UK-Political-Influence-Tracker/1.0 (civic transparency research)",
      },
    });
    if (!response.ok) {
      throw new Error(`Planning Data API returned ${response.status}: ${response.statusText}`);
    }

    const payload = (await response.json()) as EntityResponse<T>;
    out.push(...(payload.entities ?? []));
    nextUrl = payload.links?.next;
  }

  return out.slice(0, maxCount);
}

async function fetchPlanningAppsWithPoints(
  url: string,
  targetParsedApps: number,
  scanCap: number,
): Promise<{
  entities: PlanningEntity[];
  scanned: number;
  parseOk: number;
  parseFail: number;
  rawPointPresent: number;
  rawPointMissing: number;
  rawPointUnparseable: number;
}> {
  const entities: PlanningEntity[] = [];
  let nextUrl: string | undefined = url;
  let scanned = 0;
  let parseOk = 0;
  let parseFail = 0;
  let rawPointPresent = 0;
  let rawPointMissing = 0;
  let rawPointUnparseable = 0;

  while (nextUrl && entities.length < targetParsedApps && scanned < scanCap) {
    const response = await fetch(nextUrl, {
      headers: {
        Accept: "application/json",
        "User-Agent": "UK-Political-Influence-Tracker/1.0 (civic transparency research)",
      },
    });
    if (!response.ok) {
      throw new Error(`Planning Data API returned ${response.status}: ${response.statusText}`);
    }

    const payload = (await response.json()) as EntityResponse<PlanningEntity>;
    const batch = payload.entities ?? [];

    for (const e of batch) {
      if (scanned >= scanCap || entities.length >= targetParsedApps) break;
      scanned++;

      const rawPoint = e.point?.trim() || e.geometry?.trim();
      const point = parseWktPoint(e.point) ?? parseWktPoint(e.geometry);
      if (!point) {
        parseFail++;
        if (rawPoint) rawPointUnparseable++;
        else rawPointMissing++;
        continue;
      }
      parseOk++;
      if (rawPoint) rawPointPresent++;
      // Keep only the entities with parseable point; we’ll spatial-map them later.
      entities.push(e);
      void rawPoint; // keep for future debugging without changing behaviour
    }

    nextUrl = payload.links?.next;
  }

  return {
    entities,
    scanned,
    parseOk,
    parseFail,
    rawPointPresent,
    rawPointMissing,
    rawPointUnparseable,
  };
}

function lpaNameToSlug(name: string): string {
  return name
    .replace(/\s+LPA$/i, "")
    .trim()
    .toLowerCase()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");
}

async function main() {
  console.log("Local Planning Applications Importer (Spatial)");
  console.log("================================================");

  const run = await createIngestionRun({});
  await updateIngestionRunStatus(run.id, {
    status: "running",
    startedAt: new Date(),
  });

  try {
    const councilsRows = await db
      .select({ id: councils.id, slug: councils.slug, name: councils.name, gssCode: councils.gssCode })
      .from(councils);

    const gssToCouncilId = new Map<string, number>();
    const slugToCouncilId = new Map<string, number>();
    for (const c of councilsRows) {
      if (c.gssCode) gssToCouncilId.set(c.gssCode, c.id);
      slugToCouncilId.set(c.slug, c.id);
    }

    const lpaEndpoint = `${LPA_ENDPOINT_BASE}&field=reference&field=name&field=geometry`;
    const lpas = await fetchAllEntities<LpaEntity>(lpaEndpoint, Number.POSITIVE_INFINITY);
    console.log(`Fetched ${lpas.length} LPAs (with geometry)`);

    const shapes: LpaShape[] = [];
    let lpasMatched = 0;
    let lpasParsed = 0;

    for (const lpa of lpas) {
      const ref = lpa.reference?.trim();
      if (!ref) continue;

      const councilId = gssToCouncilId.get(ref) ?? slugToCouncilId.get(lpaNameToSlug(lpa.name ?? ""));
      if (!councilId) continue;

      const polygons = parseWktMultiPolygon(lpa.geometry);
      if (polygons.length === 0) continue;

      const bbox = computeBbox(polygons);
      shapes.push({ reference: ref, councilId, polygons, bbox });
      lpasMatched++;
      lpasParsed++;
    }

    console.log(`Parsed ${lpasParsed}/${lpasMatched} LPA geometries into shapes`);
    if (shapes.length === 0) {
      await updateIngestionRunStatus(run.id, {
        status: "completed",
        completedAt: new Date(),
        recordsCreated: 0,
        recordsUpdated: 0,
        recordsErrored: 0,
      });
      return;
    }

    const planningEndpoint = `${PLANNING_ENDPOINT_BASE}&field=entity&field=reference&field=name&field=description&field=decision-date&field=point&field=geometry&field=address-text`;
    console.log(
      `Scanning planning applications for ${MAX_PLANNING_APPS} with parseable points (scan cap ${PLANNING_SCAN_CAP})...`,
    );
    const scanResult = await fetchPlanningAppsWithPoints(
      planningEndpoint,
      MAX_PLANNING_APPS,
      PLANNING_SCAN_CAP,
    );
    console.log(
      `Fetched ${scanResult.entities.length} planning applications with parseable points ` +
        `(scanned=${scanResult.scanned}, parseOk=${scanResult.parseOk}, parseFail=${scanResult.parseFail}, rawPointPresent=${scanResult.rawPointPresent}, rawPointMissing=${scanResult.rawPointMissing}, rawPointUnparseable=${scanResult.rawPointUnparseable})`,
    );
    const entries = scanResult.entities;

    const source = await getOrCreateSource({
      name: "Planning Data - Planning Applications (Spatial)",
      sourceType: "other",
      url: planningEndpoint,
      excerpt: `Imported ${entries.length} planning applications using spatial point-in-polygon matching with local-planning-authority geometries.`,
    });

    await fetchAndStoreRaw(
      source.id,
      entries.map((entry, i) => ({
        rowIndex: i,
        rawData: JSON.stringify(entry),
      })),
    );

    let created = 0;
    let updated = 0;
    let skipped = 0;
    let errored = 0;
    let mapped = 0;
    for (const entry of entries) {
      try {
        const reference = entry.reference?.trim();
        if (!reference) {
          skipped++;
          continue;
        }

        const title = entry.name?.trim() || entry.description?.trim() || null;
        const decidedAt = toPgDateString(parseDateOrNull(entry["decision-date"]));
        const addressText = entry["address-text"]?.trim() || null;

        const rawPoint = entry.point?.trim() || entry.geometry?.trim();
        const point = parseWktPoint(entry.point) ?? parseWktPoint(entry.geometry);
        if (!point) {
          skipped++;
          continue;
        }

        let councilId: number | null = null;
        for (const shape of shapes) {
          if (!inBbox(point, shape.bbox)) continue;
          // MultiPolygon => list of polygons => each polygon is list of rings.
          for (const polygon of shape.polygons) {
            if (pointInPolygon(point, polygon)) {
              councilId = shape.councilId;
              break;
            }
          }
          if (councilId) break;
        }

        if (!councilId) {
          skipped++;
          continue;
        }
        mapped++;

        const existing = await db
          .select({ id: planningApplications.id })
          .from(planningApplications)
          .where(and(eq(planningApplications.councilId, councilId), eq(planningApplications.reference, reference)))
          .limit(1);

        if (existing.length > 0) {
          await db
            .update(planningApplications)
            .set({
              title,
              addressText,
              applicantRaw: "Unknown applicant",
              organisationId: null,
              status: null,
              decidedAt,
              sourceUrl: entry.entity ? `https://www.planning.data.gov.uk/entity/${entry.entity}.json` : null,
              sourceId: source.id,
              updatedAt: new Date(),
            })
            .where(eq(planningApplications.id, existing[0].id));
          updated++;
        } else {
          await db.insert(planningApplications).values({
            councilId,
            reference,
            title,
            addressText,
            applicantRaw: "Unknown applicant",
            organisationId: null,
            status: null,
            decidedAt,
            sourceUrl: entry.entity ? `https://www.planning.data.gov.uk/entity/${entry.entity}.json` : null,
            sourceId: source.id,
          });
          created++;
        }
      } catch (err) {
        errored++;
        console.error(`  Planning row failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    await updateIngestionRunStatus(run.id, {
      status: "completed",
      completedAt: new Date(),
      recordsCreated: created,
      recordsUpdated: updated,
      recordsErrored: errored,
    });

    console.log(`\nDone! Created=${created} Updated=${updated} Mapped=${mapped} Skipped=${skipped} Errored=${errored}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`Import failed: ${msg}`);
    await updateIngestionRunStatus(run.id, {
      status: "failed",
      completedAt: new Date(),
      errorMessage: msg,
    });
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});

