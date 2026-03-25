import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { and, eq } from "drizzle-orm";
import { createIngestionRun, updateIngestionRunStatus } from "@workspace/db/queries";
import { councils, planningApplications } from "@workspace/db";
import { db } from "@workspace/db/ingestion/pipeline";
import { getOrCreateSource, fetchAndStoreRaw, pool } from "../pipeline.js";

const PLANNING_ENDPOINT =
  "https://www.planning.data.gov.uk/entity.json?dataset=planning-application&limit=500";
const LPA_ENDPOINT =
  "https://www.planning.data.gov.uk/entity.json?dataset=local-planning-authority&limit=500";

type PlanningEntity = {
  entity?: number;
  reference?: string;
  description?: string;
  name?: string;
  ["decision-date"]?: string;
  ["organisation-entity"]?: string | number;
};

type LpaEntity = {
  name?: string;
  reference?: string;
  ["organisation-entity"]?: string | number;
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

/** Drizzle `date` columns expect `YYYY-MM-DD` strings, not `Date` objects. */
function toPgDateString(d: Date | null): string | null {
  if (!d || Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

async function fetchAllEntities<T>(url: string, maxPages: number): Promise<T[]> {
  const out: T[] = [];
  let nextUrl: string | undefined = url;
  let page = 0;

  while (nextUrl && page < maxPages) {
    const response = await fetch(nextUrl, {
      headers: {
        Accept: "application/json",
        "User-Agent": "UK-Political-Influence-Tracker/1.0 (civic transparency research)",
      },
    });
    if (!response.ok) {
      throw new Error(
        `Planning Data API returned ${response.status}: ${response.statusText}`,
      );
    }

    const payload = (await response.json()) as EntityResponse<T>;
    out.push(...(payload.entities ?? []));
    nextUrl = payload.links?.next;
    page++;
  }

  return out;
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

async function buildOrgEntityToCouncilMap(): Promise<Map<string, number>> {
  // Fetch all LPAs (the API is paginated via `links.next`).
  const lpas = await fetchAllEntities<LpaEntity>(LPA_ENDPOINT, Number.POSITIVE_INFINITY);
  const councilRows = await db
    .select({
      id: councils.id,
      slug: councils.slug,
      name: councils.name,
      gssCode: councils.gssCode,
    })
    .from(councils);

  const byGss = new Map<string, number>();
  for (const c of councilRows) {
    if (c.gssCode) byGss.set(c.gssCode, c.id);
  }

  const bySlug = new Map<string, (typeof councilRows)[0]>();
  for (const c of councilRows) {
    bySlug.set(c.slug, c);
  }

  const byOrgEntity = new Map<string, number>();
  let lpaWithOrgEntity = 0;
  let lpaMatchedByGss = 0;
  let lpaMatchedByName = 0;
  const idToCouncil = new Map<number, (typeof councilRows)[0]>();
  for (const c of councilRows) idToCouncil.set(c.id, c);
  for (const lpa of lpas) {
    const orgEntity = lpa["organisation-entity"];
    const ref = lpa.reference?.trim();
    if (!orgEntity) continue;
    lpaWithOrgEntity++;

    let councilId = ref ? byGss.get(ref) ?? null : null;
    if (!councilId && lpa.name) {
      const slug = lpaNameToSlug(lpa.name);
      const council = bySlug.get(slug);
      if (council) {
        councilId = council.id;
        if (ref && !council.gssCode) {
          await db
            .update(councils)
            .set({ gssCode: ref, updatedAt: new Date() })
            .where(eq(councils.id, council.id));
          byGss.set(ref, council.id);
        }
      }
    }

    if (councilId) {
      byOrgEntity.set(String(orgEntity), councilId);
      if (ref && byGss.get(ref) === councilId) lpaMatchedByGss++;
      else lpaMatchedByName++;
    }
  }

  console.log(
    `LPA matcher: lpas=${lpas.length}, orgEntity=${lpaWithOrgEntity}, matched=${byOrgEntity.size}, matchedByGss=${lpaMatchedByGss}, matchedByName=${lpaMatchedByName}`,
  );

  const sampleMappings = [...byOrgEntity.entries()]
    .slice(0, 10)
    .map(([orgEntity, councilId]) => {
      const c = idToCouncil.get(councilId);
      return `${orgEntity}=>${c?.name ?? councilId}`;
    });
  console.log(`LPA orgEntity->council sample: ${sampleMappings.join(" | ")}`);

  // Log a few council/gss samples to verify alignment quickly.
  const sampleCouncil = councilRows.find((c) => c.gssCode) ?? councilRows[0];
  if (sampleCouncil) {
    console.log(
      `Council sample: name=${sampleCouncil.name}, slug=${sampleCouncil.slug}, gssCode=${sampleCouncil.gssCode}`,
    );
  }
  return byOrgEntity;
}

function planningRefPrefix(reference: string): string | null {
  const r = reference.trim().toUpperCase();
  if (!r) return null;
  // Common format: "ABC/2024/1234" -> prefix "ABC"
  const slash = r.indexOf("/");
  if (slash > 0) return r.slice(0, slash);
  // Fallback: leading alpha chunk
  const m = r.match(/^[A-Z]{2,6}/);
  return m?.[0] ?? null;
}

async function buildReferencePrefixToCouncilMap(): Promise<Map<string, number>> {
  const rows = await db
    .select({
      councilId: planningApplications.councilId,
      reference: planningApplications.reference,
    })
    .from(planningApplications);

  const counts = new Map<string, Map<number, number>>();
  for (const row of rows) {
    if (!row.reference) continue;
    const p = planningRefPrefix(row.reference);
    if (!p) continue;
    const byCouncil = counts.get(p) ?? new Map<number, number>();
    byCouncil.set(row.councilId, (byCouncil.get(row.councilId) ?? 0) + 1);
    counts.set(p, byCouncil);
  }

  const out = new Map<string, number>();
  for (const [p, byCouncil] of counts.entries()) {
    const sorted = [...byCouncil.entries()].sort((a, b) => b[1] - a[1]);
    if (sorted.length > 0) out.set(p, sorted[0][0]);
  }
  return out;
}

async function main() {
  console.log("Local Planning Applications Importer (Planning Data)");
  console.log("====================================================");

  const run = await createIngestionRun({});
  await updateIngestionRunStatus(run.id, {
    status: "running",
    startedAt: new Date(),
  });

  try {
    console.log(`Fetching: ${PLANNING_ENDPOINT}`);
    const entries = await fetchAllEntities<PlanningEntity>(PLANNING_ENDPOINT, Number.POSITIVE_INFINITY);
    console.log(`Fetched ${entries.length} planning applications`);

    const orgEntityToCouncilId = await buildOrgEntityToCouncilMap();
    const refPrefixToCouncilId = await buildReferencePrefixToCouncilMap();
    console.log(`Mapped ${orgEntityToCouncilId.size} planning authorities to councils`);
    console.log(`Reference-prefix fallback map size: ${refPrefixToCouncilId.size}`);

    const entryOrgCounts = new Map<string, number>();
    for (const e of entries) {
      const orgEntity = e["organisation-entity"];
      if (orgEntity == null || orgEntity === "") continue;
      const key = String(orgEntity);
      entryOrgCounts.set(key, (entryOrgCounts.get(key) ?? 0) + 1);
    }
    console.log(
      `Planning entries orgEntity sample: ${[...entryOrgCounts.entries()].slice(0, 10).map(([k, v]) => `${k}:${v}`).join(" | ")}`,
    );

    let mappedEntries = 0;
    let mappedByPrefix = 0;
    for (const e of entries) {
      const orgEntity = e["organisation-entity"];
      const refPrefix = e.reference ? planningRefPrefix(e.reference) : null;
      if (orgEntity != null && orgEntity !== "" && orgEntityToCouncilId.has(String(orgEntity))) {
        mappedEntries++;
      } else if (refPrefix && refPrefixToCouncilId.has(refPrefix)) {
        mappedEntries++;
        mappedByPrefix++;
      }
    }
    console.log(
      `Planning entries mapped: ${mappedEntries}/${entries.length} (by orgEntity=${mappedEntries - mappedByPrefix}, by prefix fallback=${mappedByPrefix})`,
    );

    if (mappedEntries === 0) {
      console.error(
        "No planning applications could be mapped to councils using the current Planning Data fields. " +
          "Likely the planning-application `organisation-entity` identifiers are not cross-wired to local-planning-authority councils in this API.",
      );
      const sampleCap = Math.min(
        parseInt(process.env.LOCAL_PLANNING_UNMAPPED_SAMPLE_CAP ?? "5000", 10) || 5000,
        entries.length,
      );
      const outPath = join(process.cwd(), ".cache", "import-uncategorised", "local-planning-unmapped-sample.jsonl");
      try {
        await mkdir(dirname(outPath), { recursive: true });
        const sample = entries.slice(0, sampleCap);
        const lines = sample.map((e) =>
          JSON.stringify({
            kind: "local_planning_unmapped_sample",
            entity: e.entity,
            reference: e.reference,
            name: e.name,
            organisationEntity: e["organisation-entity"],
            description:
              typeof e.description === "string" ? e.description.slice(0, 500) : undefined,
          }),
        );
        await writeFile(outPath, `${lines.join("\n")}\n`, "utf8");
        console.log(
          `Assessment: wrote ${sample.length}/${entries.length} planning rows (sample) to ${outPath} for org-entity / council wiring QA.`,
        );
      } catch (e) {
        console.warn("Could not write local-planning unmapped sample file:", e);
      }
      await updateIngestionRunStatus(run.id, {
        status: "completed",
        completedAt: new Date(),
        recordsCreated: 0,
        recordsUpdated: 0,
        recordsErrored: 0,
      });
      return;
    }

    const source = await getOrCreateSource({
      name: "Planning Data - Planning Applications",
      sourceType: "other",
      url: PLANNING_ENDPOINT,
      excerpt: `Imported ${entries.length} planning application rows from planning.data.gov.uk.`,
    });

    const rawRows = entries.map((entry, i) => ({
      rowIndex: i,
      rawData: JSON.stringify(entry),
    }));
    await fetchAndStoreRaw(source.id, rawRows);

    let created = 0;
    let updated = 0;
    let skipped = 0;
    let errored = 0;

    for (const entry of entries) {
      try {
        const reference = entry.reference?.trim();
        const orgEntity = entry["organisation-entity"];
        if (!reference || !orgEntity) {
          skipped++;
          continue;
        }

        let councilId = orgEntity ? orgEntityToCouncilId.get(String(orgEntity)) : undefined;
        if (!councilId) {
          const prefix = planningRefPrefix(reference);
          if (prefix) councilId = refPrefixToCouncilId.get(prefix);
        }
        if (!councilId) {
          skipped++;
          continue;
        }

        const title = entry.name?.trim() || entry.description?.trim() || null;
        const decidedAt = toPgDateString(parseDateOrNull(entry["decision-date"]));

        const existing = await db
          .select({ id: planningApplications.id })
          .from(planningApplications)
          .where(
            and(
              eq(planningApplications.councilId, councilId),
              eq(planningApplications.reference, reference),
            ),
          )
          .limit(1);

        if (existing.length > 0) {
          await db
            .update(planningApplications)
            .set({
              title,
              status: null,
              decidedAt,
              sourceUrl: `https://www.planning.data.gov.uk/entity/${entry.entity ?? ""}.json`,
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
            addressText: null,
            applicantRaw: "Unknown applicant",
            organisationId: null,
            status: null,
            decidedAt,
            sourceUrl: `https://www.planning.data.gov.uk/entity/${entry.entity ?? ""}.json`,
            sourceId: source.id,
          });
          created++;
        }
      } catch (err) {
        errored++;
        console.error(
          `  Planning row failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    await updateIngestionRunStatus(run.id, {
      status: "completed",
      completedAt: new Date(),
      recordsCreated: created,
      recordsUpdated: updated,
      recordsErrored: errored,
    });

    console.log(
      `\nDone! Created: ${created}, Updated: ${updated}, Skipped: ${skipped}, Errored: ${errored}`,
    );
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
