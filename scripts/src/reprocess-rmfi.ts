import { db, sourceRecordsRaw, sources, relationships } from "@workspace/db";
import { and, desc, eq } from "drizzle-orm";
import { createIngestionRun, updateIngestionRunStatus, createIngestionRunItem } from "@workspace/db/queries";
import {
  findOrCreateOrganisation,
  findOrCreatePerson,
  linkEntity,
  pool,
  upsertCanonicalRecord,
  upsertInterestDetail,
  upsertTravelDetail,
} from "./pipeline.js";

type ApiField = {
  name?: string | null;
  value?: unknown;
  values?: ApiField[][] | null;
};

type ApiInterest = {
  id?: number;
  summary?: string | null;
  category?: { name?: string | null } | null;
  member?: {
    nameDisplayAs?: string | null;
    nameListAs?: string | null;
    house?: string | null;
    party?: string | null;
    memberFrom?: string | null;
  } | null;
  registrationDate?: string | null;
  fields?: ApiField[] | null;
};

const TRAVEL_CATEGORIES = new Set(["Visits outside the UK"]);

function getFieldValue(fields: ApiField[] | null | undefined, name: string): string | null {
  if (!fields) return null;
  const f = fields.find((x) => x.name === name);
  if (!f || f.value == null) return null;
  return String(f.value).trim() || null;
}

function getFieldValues(fields: ApiField[] | null | undefined, name: string): Record<string, unknown>[] {
  if (!fields) return [];
  const f = fields.find((x) => x.name === name);
  if (!f?.values || !Array.isArray(f.values)) return [];
  const out: Record<string, unknown>[] = [];
  for (const group of f.values) {
    if (!Array.isArray(group)) continue;
    const obj: Record<string, unknown> = {};
    for (const item of group) {
      if (item?.name && item.value != null) obj[item.name] = item.value;
    }
    if (Object.keys(obj).length > 0) out.push(obj);
  }
  return out;
}

function flattenFieldText(fields: ApiField[] | null | undefined): string[] {
  if (!fields || fields.length === 0) return [];
  const out: string[] = [];
  const walk = (field: ApiField): void => {
    if (typeof field.value === "string" && field.value.trim()) out.push(field.value.trim());
    if (field.values) for (const group of field.values) for (const child of group) walk(child);
  };
  for (const field of fields) walk(field);
  return out;
}

function parseDate(v?: string | null): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

function toInterestEntry(interest: ApiInterest) {
  const mpName = interest.member?.nameDisplayAs?.trim() || interest.member?.nameListAs?.trim() || "";
  const category = interest.category?.name?.trim() || "General";
  const summary = interest.summary?.trim() || "";
  const description = [summary, flattenFieldText(interest.fields).join(" | ")].filter(Boolean).join(" | ").trim();
  if (!mpName || !description) return null;
  return {
    mpName: mpName.substring(0, 100),
    category: category.substring(0, 100),
    description: description.substring(0, 1000),
    registeredDate: parseDate(interest.registrationDate),
  };
}

function toTravelEntry(interest: ApiInterest) {
  const category = interest.category?.name?.trim() || "";
  if (!TRAVEL_CATEGORIES.has(category)) return null;
  const mpName = interest.member?.nameDisplayAs?.trim() || interest.member?.nameListAs?.trim() || "";
  const summary = interest.summary?.trim() || "";
  const description = [summary, flattenFieldText(interest.fields).join(" | ")].filter(Boolean).join(" | ").trim();
  if (!mpName || !description) return null;

  const fields = interest.fields ?? [];
  const purpose = getFieldValue(fields, "Purpose") ?? summary;
  const startDate = getFieldValue(fields, "StartDate");
  const endDate = getFieldValue(fields, "EndDate");
  const travelDates = [startDate, endDate].filter(Boolean).join(" – ") || "Date not specified";

  const visitLocs = getFieldValues(fields, "VisitLocations");
  const destinationParts: string[] = [];
  for (const loc of visitLocs) {
    const country = loc.Country ? String(loc.Country) : "";
    const dest = loc.Destination ? String(loc.Destination) : "";
    if (country) destinationParts.push(dest ? `${dest}, ${country}` : country);
  }
  const destination = destinationParts.length > 0 ? destinationParts.join("; ") : "Overseas";

  const donors = getFieldValues(fields, "Donors");
  let sponsor = "Unknown";
  let cost: string | null = null;
  if (donors.length > 0) {
    const first = donors[0];
    if (first.Name) sponsor = String(first.Name).substring(0, 200);
    if (first.Value) cost = String(first.Value);
  }

  return {
    mpName: mpName.substring(0, 100),
    category: category.substring(0, 100),
    description: description.substring(0, 1000),
    registeredDate: parseDate(interest.registrationDate),
    destination: destination.substring(0, 255),
    purpose: purpose.substring(0, 500),
    cost,
    sponsor: sponsor.substring(0, 255),
    travelDates: travelDates.substring(0, 100),
  };
}

async function getLatestRmfiSourceId(): Promise<number | null> {
  const withRawRows = await db
    .select({ sourceId: sourceRecordsRaw.sourceId })
    .from(sourceRecordsRaw)
    .innerJoin(sources, eq(sources.id, sourceRecordsRaw.sourceId))
    .where(eq(sources.sourceType, "register_of_interests"))
    .orderBy(desc(sourceRecordsRaw.id))
    .limit(1);
  if (withRawRows[0]?.sourceId) return withRawRows[0].sourceId;

  const rows = await db
    .select({ id: sources.id })
    .from(sources)
    .where(eq(sources.sourceType, "register_of_interests"))
    .orderBy(desc(sources.updatedAt))
    .limit(1);
  return rows[0]?.id ?? null;
}

function looksLikeRmfiRaw(rawData: string | null): boolean {
  if (!rawData) return false;
  try {
    const parsed = JSON.parse(rawData) as Record<string, unknown>;
    return (
      typeof parsed === "object" &&
      parsed !== null &&
      ("member" in parsed || "category" in parsed) &&
      ("summary" in parsed || "fields" in parsed)
    );
  } catch {
    return false;
  }
}

async function findFallbackRmfiSourceIdByRawShape(): Promise<number | null> {
  const recentRaw = await db
    .select({
      sourceId: sourceRecordsRaw.sourceId,
      rawData: sourceRecordsRaw.rawData,
    })
    .from(sourceRecordsRaw)
    .orderBy(desc(sourceRecordsRaw.id))
    .limit(5000);

  for (const row of recentRaw) {
    if (looksLikeRmfiRaw(row.rawData)) return row.sourceId;
  }
  return null;
}

async function main() {
  const dryRun = ["1", "true", "yes"].includes(
    (process.env.REPROCESS_DRY_RUN ?? "").toLowerCase(),
  );
  let sourceId = process.env.REPROCESS_SOURCE_ID
    ? Number(process.env.REPROCESS_SOURCE_ID)
    : await getLatestRmfiSourceId();
  if (!sourceId || !Number.isFinite(sourceId)) {
    throw new Error("No register_of_interests source found. Run import:rmfi first.");
  }

  const run = dryRun ? null : await createIngestionRun({ sourceId });
  if (run) {
    await updateIngestionRunStatus(run.id, { status: "running", startedAt: new Date() });
  }

  const batchSize = Number(process.env.REPROCESS_BATCH_SIZE ?? 1000);
  let offset = 0;
  let created = 0;
  let updated = 0;
  let errored = 0;
  let processed = 0;
  let travelCount = 0;
  let interestCount = 0;

  console.log("Reprocess RMFI from raw rows");
  console.log("============================");
  console.log(`sourceId=${sourceId} batchSize=${batchSize} dryRun=${dryRun ? "on" : "off"}`);

  try {
    const sourceRawCountRows = await db
      .select({ count: sourceRecordsRaw.id })
      .from(sourceRecordsRaw)
      .where(eq(sourceRecordsRaw.sourceId, sourceId))
      .limit(1);
    if (sourceRawCountRows.length === 0 && !process.env.REPROCESS_SOURCE_ID) {
      const fallbackSourceId = await findFallbackRmfiSourceIdByRawShape();
      if (fallbackSourceId && fallbackSourceId !== sourceId) {
        sourceId = fallbackSourceId;
        console.log(`No raw rows for initial source. Auto-switched to RMFI-like sourceId=${sourceId}.`);
      } else {
        throw new Error(
          "No RMFI raw rows found. Set REPROCESS_SOURCE_ID to a source id that has stored RMFI raw rows.",
        );
      }
    }

    while (true) {
      const raw = await db
        .select({
          id: sourceRecordsRaw.id,
          rowIndex: sourceRecordsRaw.rowIndex,
          rawData: sourceRecordsRaw.rawData,
        })
        .from(sourceRecordsRaw)
        .where(eq(sourceRecordsRaw.sourceId, sourceId))
        .orderBy(sourceRecordsRaw.id)
        .limit(batchSize)
        .offset(offset);
      if (raw.length === 0) break;

      for (const row of raw) {
        try {
          if (!row.rawData) {
            errored++;
            continue;
          }
          const interest = JSON.parse(row.rawData) as ApiInterest;
          let recordId: number | null = null;

          const travel = toTravelEntry(interest);
          if (travel) {
            if (dryRun) {
              processed++;
              travelCount++;
              continue;
            }
            if (interest.id == null) {
              errored++;
              continue;
            }
            const ext = {
              externalIdType: "rmfi_interest_id" as const,
              externalId: String(interest.id),
              parseVersion: "rmfi_v1",
            };
            const person = await findOrCreatePerson({
              name: travel.mpName,
              chamber: interest.member?.house === "Lords" ? "House of Lords" : "House of Commons",
              party: interest.member?.party ?? undefined,
              constituency: interest.member?.memberFrom ?? undefined,
            });

            let orgId: number | null = null;
            if (travel.sponsor && travel.sponsor !== "Unknown") {
              const org = await findOrCreateOrganisation({ name: travel.sponsor, orgType: "Other" });
              orgId = org.id;
            }

            const record = await upsertCanonicalRecord({
              title: `${travel.category}: ${travel.mpName} – ${travel.destination}`.substring(0, 255),
              summary: travel.description,
              recordType: "travel",
              reviewStatus: "auto_ingested",
              directness: "direct",
              confidenceBand: "medium",
              date: travel.registeredDate ?? undefined,
              amount: travel.cost ?? undefined,
              sourceId,
              rawSourceRowId: row.id,
              ...ext,
              personId: person.id,
              organisationId: orgId ?? undefined,
            });
            recordId = record.id;
            await upsertTravelDetail({
              recordId,
              destination: travel.destination,
              purpose: travel.purpose,
              cost: travel.cost ?? undefined,
              sponsor: travel.sponsor,
              travelDates: travel.travelDates,
            });
            await linkEntity(recordId, { type: "person", id: person.id });
            if (orgId) {
              const hasRel = await db
                .select({ id: relationships.id })
                .from(relationships)
                .where(and(eq(relationships.recordId, recordId), eq(relationships.relationType, "sponsored_travel_for")))
                .limit(1);
              if (hasRel.length === 0) {
                await db.insert(relationships).values({
                  relationType: "sponsored_travel_for",
                  sourceEntityId: orgId,
                  sourceEntityType: "organisation",
                  targetEntityId: person.id,
                  targetEntityType: "person",
                  recordId,
                  sourceId,
                  directness: "direct",
                  confidenceBand: "high",
                  reviewStatus: "auto_ingested",
                  label: `Sponsored travel: ${travel.destination}`,
                });
              }
            }
            travelCount++;
            if (record.isNew) created++;
            else updated++;
          } else {
            const entry = toInterestEntry(interest);
            if (!entry) continue;
            if (dryRun) {
              processed++;
              interestCount++;
              continue;
            }
            if (interest.id == null) {
              errored++;
              continue;
            }
            const ext = {
              externalIdType: "rmfi_interest_id" as const,
              externalId: String(interest.id),
              parseVersion: "rmfi_v1",
            };
            const person = await findOrCreatePerson({
              name: entry.mpName,
              chamber: interest.member?.house === "Lords" ? "House of Lords" : "House of Commons",
              party: interest.member?.party ?? undefined,
              constituency: interest.member?.memberFrom ?? undefined,
            });
            const record = await upsertCanonicalRecord({
              title: `${entry.category}: ${entry.mpName}`.substring(0, 255),
              summary: entry.description,
              recordType: "interest",
              reviewStatus: "auto_ingested",
              directness: "direct",
              confidenceBand: "medium",
              date: entry.registeredDate ?? undefined,
              sourceId,
              rawSourceRowId: row.id,
              ...ext,
              personId: person.id,
            });
            recordId = record.id;
            await upsertInterestDetail({
              recordId,
              interestType: entry.category,
              description: entry.description,
              registeredDate: entry.registeredDate ?? undefined,
            });
            await linkEntity(recordId, { type: "person", id: person.id });
            if (record.isNew) created++;
            else updated++;
          }

          if (recordId != null) {
            processed++;
            if (run) {
              await createIngestionRunItem({
                runId: run.id,
                rawRowId: row.id,
                rowIndex: row.rowIndex ?? null,
                recordId: recordId ?? undefined,
                status: "completed",
              });
            }
          }
        } catch (err) {
          errored++;
          if (run) {
            await createIngestionRunItem({
              runId: run.id,
              rawRowId: row.id,
              rowIndex: row.rowIndex ?? null,
              status: "failed",
              errorMessage: err instanceof Error ? err.message : String(err),
            });
          }
        }
      }
      offset += raw.length;
      console.log(`[reprocess:rmfi] processed=${processed} created=${created} updated=${updated} travel=${travelCount} errored=${errored}`);
    }

    if (run) {
      await updateIngestionRunStatus(run.id, {
        status: "completed",
        completedAt: new Date(),
        recordsCreated: created,
        recordsUpdated: updated,
        recordsErrored: errored,
      });
      console.log(`Done. processed=${processed} created=${created} updated=${updated} travel=${travelCount} errored=${errored}`);
    } else {
      console.log(`Dry run complete. processed=${processed} travelCandidates=${travelCount} interestCandidates=${interestCount} errored=${errored}`);
    }
  } catch (err) {
    if (run) {
      await updateIngestionRunStatus(run.id, {
        status: "failed",
        completedAt: new Date(),
        recordsCreated: created,
        recordsUpdated: updated,
        recordsErrored: errored,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
    throw err;
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("RMFI reprocess failed:", err);
  process.exit(1);
});

