import { eq } from "drizzle-orm";
import { createIngestionRun, updateIngestionRunStatus } from "@workspace/db/queries";
import { councils } from "@workspace/db";
import { db } from "@workspace/db/ingestion/pipeline";
import { getOrCreateSource, fetchAndStoreRaw, pool } from "../pipeline.js";

const LPA_FIRST_PAGE =
  "https://www.planning.data.gov.uk/entity.json?dataset=local-planning-authority&limit=500";

type LpaEntity = {
  entity?: number;
  name?: string;
  reference?: string;
  dataset?: string;
};

type LpaResponse = {
  entities?: LpaEntity[];
  links?: { next?: string };
};

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");
}

function normaliseCouncilName(name: string): string {
  return name.replace(/\s+LPA$/i, "").trim();
}

function inferTier(name: string): string | null {
  const n = name.toLowerCase();
  if (n.includes("county")) return "county";
  if (n.includes("district")) return "district";
  if (n.includes("borough")) return "borough";
  if (n.includes("city")) return "city";
  if (n.includes("unitary")) return "unitary";
  return null;
}

async function fetchLocalPlanningAuthorities(): Promise<LpaEntity[]> {
  const out: LpaEntity[] = [];
  const seenEntityIds = new Set<number>();
  let nextUrl: string | undefined = LPA_FIRST_PAGE;
  let page = 0;

  while (nextUrl) {
    page += 1;
    const response = await fetch(nextUrl, {
      headers: {
        Accept: "application/json",
        "User-Agent": "UK-Political-Influence-Tracker/1.0 (civic transparency research)",
      },
    });
    if (!response.ok) {
      throw new Error(
        `Planning Data API returned ${response.status}: ${response.statusText} (${nextUrl})`,
      );
    }
    const payload = (await response.json()) as LpaResponse;
    const batch = payload.entities ?? [];
    for (const e of batch) {
      const id = e.entity;
      if (id != null && seenEntityIds.has(id)) continue;
      if (id != null) seenEntityIds.add(id);
      out.push(e);
    }
    nextUrl = payload.links?.next;
    console.log(`  LPA page ${page}: ${batch.length} entities (total so far: ${out.length})`);
  }

  return out;
}

async function main() {
  console.log("Local Councils Importer (Planning Data)");
  console.log("=======================================");

  const run = await createIngestionRun({});
  await updateIngestionRunStatus(run.id, {
    status: "running",
    startedAt: new Date(),
  });

  try {
    console.log(`Fetching LPA dataset (paginated): ${LPA_FIRST_PAGE}`);
    const entities = await fetchLocalPlanningAuthorities();
    console.log(`Fetched ${entities.length} local planning authority entities (all pages)`);

    const source = await getOrCreateSource({
      name: "Planning Data - Local Planning Authorities",
      sourceType: "other",
      url: LPA_FIRST_PAGE,
      excerpt: `Imported ${entities.length} local planning authority entities from planning.data.gov.uk.`,
    });

    const rawRows = entities.map((entry, i) => ({
      rowIndex: i,
      rawData: JSON.stringify(entry),
    }));
    const { rawRowIds } = await fetchAndStoreRaw(source.id, rawRows);

    let created = 0;
    let updated = 0;
    let skipped = 0;
    let errored = 0;

    for (let i = 0; i < entities.length; i++) {
      const row = entities[i];
      try {
        const rawName = row.name?.trim() ?? "";
        if (!rawName) {
          skipped++;
          continue;
        }

        const name = normaliseCouncilName(rawName);
        const slug = slugify(name);
        if (!slug) {
          skipped++;
          continue;
        }

        const gssCode = row.reference?.trim() || null;
        const tier = inferTier(name);

        const existing = await db
          .select({ id: councils.id })
          .from(councils)
          .where(eq(councils.slug, slug))
          .limit(1);

        if (existing.length > 0) {
          await db
            .update(councils)
            .set({
              name,
              gssCode,
              tier,
              country: "England",
              updatedAt: new Date(),
            })
            .where(eq(councils.id, existing[0].id));
          updated++;
        } else {
          await db.insert(councils).values({
            slug,
            name,
            country: "England",
            gssCode,
            tier,
            websiteUrl: null,
          });
          created++;
        }

        // Touch the id to keep raw-row index alignment for ingestion diagnostics.
        void rawRowIds[i];
      } catch (err) {
        errored++;
        console.error(
          `  Entity ${i} failed: ${err instanceof Error ? err.message : String(err)}`,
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
