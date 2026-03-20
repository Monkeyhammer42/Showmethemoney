import {
  getOrCreateSource,
  findOrCreatePerson,
  findOrCreateOrganisation,
  fetchAndStoreRaw,
  upsertCanonicalRecord,
  upsertInterestDetail,
  upsertTravelDetail,
  linkEntity,
  pool,
} from "../pipeline.js";
import { db, relationships } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import {
  createIngestionRun,
  updateIngestionRunStatus,
  createIngestionRunItem,
} from "@workspace/db/queries";

const INTERESTS_API_BASE = "https://interests-api.parliament.uk/api/v1";
const INTERESTS_ENDPOINT = `${INTERESTS_API_BASE}/Interests`;

/** Categories that should be imported as travel records (not interests). */
const TRAVEL_CATEGORIES = new Set(["Visits outside the UK"]);

type InterestEntry = {
  mpName: string;
  category: string;
  description: string;
  registeredDate?: Date | null;
};

type TravelEntry = {
  mpName: string;
  category: string;
  description: string;
  registeredDate?: Date | null;
  destination: string;
  purpose: string;
  cost: string | null;
  sponsor: string;
  travelDates: string;
};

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

type InterestsSearchResponse = {
  items?: ApiInterest[];
  totalResults?: number;
};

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
    if (typeof field.value === "string" && field.value.trim()) {
      out.push(field.value.trim());
    }
    if (field.values) {
      for (const group of field.values) {
        for (const child of group) walk(child);
      }
    }
  };

  for (const field of fields) walk(field);
  return out;
}

function toInterestEntry(interest: ApiInterest): InterestEntry | null {
  const mpName =
    interest.member?.nameDisplayAs?.trim() ||
    interest.member?.nameListAs?.trim() ||
    "";
  const category = interest.category?.name?.trim() || "General";
  const summary = interest.summary?.trim() || "";
  const fieldText = flattenFieldText(interest.fields).join(" | ");
  const description = [summary, fieldText].filter(Boolean).join(" | ").trim();

  if (!mpName || !description) return null;

  const registeredDate =
    interest.registrationDate && typeof interest.registrationDate === "string"
      ? new Date(interest.registrationDate)
      : null;

  return {
    mpName: mpName.substring(0, 100),
    category: category.substring(0, 100),
    description: description.substring(0, 1000),
    registeredDate: registeredDate && !Number.isNaN(registeredDate.getTime()) ? registeredDate : null,
  };
}

function parseTravelFromApiInterest(interest: ApiInterest): TravelEntry | null {
  const category = interest.category?.name?.trim() || "";
  if (!TRAVEL_CATEGORIES.has(category)) return null;

  const mpName =
    interest.member?.nameDisplayAs?.trim() ||
    interest.member?.nameListAs?.trim() ||
    "";
  const summary = interest.summary?.trim() || "";
  const fieldText = flattenFieldText(interest.fields).join(" | ");
  const description = [summary, fieldText].filter(Boolean).join(" | ").trim();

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

  const registeredDate =
    interest.registrationDate && typeof interest.registrationDate === "string"
      ? new Date(interest.registrationDate)
      : null;

  return {
    mpName: mpName.substring(0, 100),
    category: category.substring(0, 100),
    description: description.substring(0, 1000),
    registeredDate: registeredDate && !Number.isNaN(registeredDate.getTime()) ? registeredDate : null,
    destination: destination.substring(0, 255),
    purpose: purpose.substring(0, 500),
    cost,
    sponsor: sponsor.substring(0, 255),
    travelDates: travelDates.substring(0, 100),
  };
}

async function fetchAllInterests(): Promise<ApiInterest[]> {
  const all: ApiInterest[] = [];
  const take = 20; // API max
  let skip = 0;

  while (true) {
    const url = new URL(INTERESTS_ENDPOINT);
    url.searchParams.set("Skip", String(skip));
    url.searchParams.set("Take", String(take));
    url.searchParams.set("SortOrder", "PublishingDateDescending");
    url.searchParams.set("ExpandChildInterests", "true");

    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "UK-Political-Influence-Tracker/1.0 (civic transparency research)",
      },
    });

    if (!response.ok) {
      throw new Error(
        `Interests API returned ${response.status}: ${response.statusText}`,
      );
    }

    const payload = (await response.json()) as InterestsSearchResponse;
    const items = payload.items ?? [];
    all.push(...items);

    if (items.length < take) {
      break;
    }

    skip += items.length;
  }

  return all;
}

async function main() {
  console.log("Register of Members' Financial Interests Importer");
  console.log("==================================================");

  const run = await createIngestionRun({});
  await updateIngestionRunStatus(run.id, {
    status: "running",
    startedAt: new Date(),
  });

  try {
    console.log(`Fetching: ${INTERESTS_ENDPOINT}`);
    const interests = await fetchAllInterests();
    console.log(`Fetched ${interests.length} interests from API`);

    const source = await getOrCreateSource({
      name: "Register of Members' Financial Interests",
      sourceType: "register_of_interests",
      url: INTERESTS_ENDPOINT,
      excerpt: `Parsed ${interests.length} declarations from the Register of Interests API (interests + travel).`,
    });

    const rawRows = interests.map((interest, i) => ({
      rowIndex: i,
      rawData: JSON.stringify(interest),
    }));
    const { rawRowIds } = await fetchAndStoreRaw(source.id, rawRows);

    let created = 0;
    let updated = 0;
    let errored = 0;
    let travelCount = 0;

    for (let i = 0; i < interests.length; i++) {
      const interest = interests[i];
      let recordId = 0;
      try {
        const travelEntry = parseTravelFromApiInterest(interest);

        if (travelEntry) {
          const person = await findOrCreatePerson({
            name: travelEntry.mpName,
            chamber: interest.member?.house === "Lords" ? "House of Lords" : "House of Commons",
            party: interest.member?.party ?? undefined,
            constituency: interest.member?.memberFrom ?? undefined,
          });

          let orgId: number | null = null;
          if (travelEntry.sponsor && travelEntry.sponsor !== "Unknown") {
            const org = await findOrCreateOrganisation({
              name: travelEntry.sponsor,
              orgType: "Other",
            });
            orgId = org.id;
          }

          const title = `${travelEntry.category}: ${travelEntry.mpName} – ${travelEntry.destination}`;
          const record = await upsertCanonicalRecord({
            title: title.substring(0, 255),
            summary: travelEntry.description,
            recordType: "travel",
            reviewStatus: "auto_ingested",
            directness: "direct",
            confidenceBand: "medium",
            date: travelEntry.registeredDate ?? undefined,
            amount: travelEntry.cost ?? undefined,
            sourceId: source.id,
            rawSourceRowId: rawRowIds[i],
            personId: person.id,
            organisationId: orgId ?? undefined,
          });

          await upsertTravelDetail({
            recordId: record.id,
            destination: travelEntry.destination,
            purpose: travelEntry.purpose,
            cost: travelEntry.cost ?? undefined,
            sponsor: travelEntry.sponsor,
            travelDates: travelEntry.travelDates,
          });

          await linkEntity(record.id, { type: "person", id: person.id });

          if (orgId) {
            const hasRel = await db
              .select({ id: relationships.id })
              .from(relationships)
              .where(
                and(
                  eq(relationships.recordId, record.id),
                  eq(relationships.relationType, "sponsored_travel_for"),
                ),
              )
              .limit(1);
            if (hasRel.length === 0) {
              await db.insert(relationships).values({
                relationType: "sponsored_travel_for",
                sourceEntityId: orgId,
                sourceEntityType: "organisation",
                targetEntityId: person.id,
                targetEntityType: "person",
                recordId: record.id,
                sourceId: source.id,
                directness: "direct",
                confidenceBand: "high",
                reviewStatus: "auto_ingested",
                label: `Sponsored travel: ${travelEntry.destination}`,
              });
            }
          }

          travelCount++;
          if (record.isNew) created++;
          else updated++;
          recordId = record.id;
        } else {
          const entry = toInterestEntry(interest);
          if (!entry) continue;

          const person = await findOrCreatePerson({
            name: entry.mpName,
            chamber: "House of Commons",
          });

          const title = `${entry.category}: ${entry.mpName}`;
          const record = await upsertCanonicalRecord({
            title: title.substring(0, 255),
            summary: entry.description,
            recordType: "interest",
            reviewStatus: "auto_ingested",
            directness: "direct",
            confidenceBand: "medium",
            date: entry.registeredDate ?? undefined,
            sourceId: source.id,
            rawSourceRowId: rawRowIds[i],
            personId: person.id,
          });

          await upsertInterestDetail({
            recordId: record.id,
            interestType: entry.category,
            description: entry.description,
            registeredDate: entry.registeredDate ?? undefined,
          });

          await linkEntity(record.id, { type: "person", id: person.id });

          if (record.isNew) created++;
          else updated++;
          recordId = record.id;
        }

        await createIngestionRunItem({
          runId: run.id,
          rawRowId: rawRowIds[i],
          rowIndex: i,
          recordId,
          status: "completed",
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await createIngestionRunItem({
          runId: run.id,
          rawRowId: rawRowIds[i],
          rowIndex: i,
          status: "failed",
          errorMessage: msg,
        });
        errored++;
        console.error(`  Entry ${i} failed: ${msg}`);
      }

      if ((i + 1) % 50 === 0) {
        console.log(`  Processed ${i + 1}/${interests.length} entries...`);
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
      `\nDone! Created: ${created}, Updated: ${updated}, Errored: ${errored} (${travelCount} travel records)`,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const cause = err instanceof Error && err.cause ? ` (cause: ${err.cause})` : "";
    console.error(`Import failed: ${msg}${cause}`);
    if (err instanceof Error && err.cause) {
      console.error("Underlying error:", err.cause);
    }
    if (msg.includes("fetch failed") || msg.includes("ECONNRESET")) {
      console.error("\nTip: If you already have RMFI data imported, run: pnpm --filter @workspace/scripts backfill:rmfi-travel");
      console.error("That converts existing interest records to travel (no fetch needed).");
    }
    await updateIngestionRunStatus(run.id, {
      status: "failed",
      completedAt: new Date(),
      errorMessage: msg,
    });
  }

  await pool.end();
}

main().catch((err) => {
  console.error("Fatal error:", err);
  if (err instanceof Error && err.cause) {
    console.error("Cause:", err.cause);
  }
  process.exit(1);
});
