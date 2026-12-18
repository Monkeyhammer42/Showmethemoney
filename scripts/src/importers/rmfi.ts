import {
  getOrCreateSource,
  findOrCreatePerson,
  findOrCreateOrganisation,
  findOrCreateAppg,
  fetchAndStoreRaw,
  upsertCanonicalRecord,
  upsertInterestDetail,
  upsertTravelDetail,
  linkEntity,
  insertIngestionStructuredError,
  touchSourceSuccess,
  retireUnseenRecords,
  forEachConcurrent,
  importConcurrency,
  pool,
} from "../pipeline.js";
import { parseImportCli } from "../lib/import-cli.js";
import { loadRmfiContract, validateRmfiInterestShape } from "../lib/contract-check.js";
import { db, relationships } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import {
  createIngestionRun,
  updateIngestionRunStatus,
  createIngestionRunItem,
} from "@workspace/db/queries";
import type { ApiInterest } from "../lib/rmfi-api-parse.js";
import { interestCounterparty, parseTravelFromApiInterest, toInterestEntry } from "../lib/rmfi-api-parse.js";

const INTERESTS_API_BASE = "https://interests-api.parliament.uk/api/v1";
const INTERESTS_ENDPOINT = `${INTERESTS_API_BASE}/Interests`;

type InterestsSearchResponse = {
  items?: ApiInterest[];
  totalResults?: number;
};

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

  const { dryRun, since } = parseImportCli(process.argv);
  if (dryRun) {
    console.log("Dry run: no database writes. Would fetch RMFI interests and upsert records.");
    process.exit(0);
  }
  if (since) {
    console.warn(
      "Note: --since is not applied to RMFI (API has no documented date filter); running full scan.",
    );
  }

  const run = await createIngestionRun({});
  await updateIngestionRunStatus(run.id, {
    status: "running",
    startedAt: new Date(),
  });

  const startedAt = new Date();
  try {
    console.log(`Fetching: ${INTERESTS_ENDPOINT}`);
    const interests = await fetchAllInterests();
    console.log(`Fetched ${interests.length} interests from API`);

    const rmfiContract = loadRmfiContract();
    const sample = interests[0] as unknown as Record<string, unknown> | undefined;
    if (sample) {
      const missing = validateRmfiInterestShape(sample, rmfiContract);
      if (missing.length > 0) {
        console.warn(
          `[rmfi contract] Missing required fields (upstream may have changed): ${missing.join(", ")}`,
        );
      }
    }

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

    await forEachConcurrent(interests, importConcurrency(), async (interest, i) => {
      let recordId = 0;
      try {
        if (interest.id == null) {
          await insertIngestionStructuredError({
            runId: run.id,
            sourceId: source.id,
            rawRowId: rawRowIds[i],
            errorType: "missing_interest_id",
            severity: "warning",
            message: "Parliament Interests API item missing id — skipped",
            payloadSnapshot: JSON.stringify(interest).slice(0, 4000),
          });
          errored++;
          return;
        }

        const ext = {
          externalIdType: "rmfi_interest_id" as const,
          externalId: String(interest.id),
          parseVersion: "rmfi_v1",
        };

        const travelEntry = parseTravelFromApiInterest(interest);
        // Organisation and APPG named in the register's own structured fields (not guessed from text).
        const counterparty = interestCounterparty(interest);
        const appgId = counterparty.appgName
          ? (await findOrCreateAppg({ name: counterparty.appgName })).id
          : undefined;

        if (travelEntry) {
          const person = await findOrCreatePerson({
            name: travelEntry.mpName,
            chamber: interest.member?.house === "Lords" ? "House of Lords" : "House of Commons",
            party: interest.member?.party ?? undefined,
            constituency: interest.member?.memberFrom ?? undefined,
            ids: interest.member?.id != null ? [{ type: "parliament_member_id", value: String(interest.member.id) }] : [],
            nameScope: "rmfi:member",
            sourceId: source.id,
          });

          let orgId: number | null = null;
          if (travelEntry.sponsor && travelEntry.sponsor !== "Unknown" && !travelEntry.sponsorIsPrivate) {
            // Same name scope as other declarations in this register, so a trip sponsor and a
            // gift giver with the same name in the same register are one organisation.
            const org = await findOrCreateOrganisation({
              name: travelEntry.sponsor,
              orgType: "Other",
              companiesHouseId: travelEntry.sponsorCompanyNumber ?? undefined,
              nameScope: "rmfi:counterparty",
              sourceId: source.id,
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
            ...ext,
            personId: person.id,
            organisationId: orgId ?? undefined,
            appgId,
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

          // Keep the "sponsored travel" link in step with the record (the sponsor may have been
          // re-matched, e.g. once a company number is read from its name).
          await db
            .delete(relationships)
            .where(and(eq(relationships.recordId, record.id), eq(relationships.relationType, "sponsored_travel_for")));
          if (orgId) {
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

          travelCount++;
          if (record.isNew) created++;
          else updated++;
          recordId = record.id;
        } else {
          const entry = toInterestEntry(interest);
          if (!entry) return;

          const person = await findOrCreatePerson({
            name: entry.mpName,
            chamber: interest.member?.house === "Lords" ? "House of Lords" : "House of Commons",
            ids: interest.member?.id != null ? [{ type: "parliament_member_id", value: String(interest.member.id) }] : [],
            nameScope: "rmfi:member",
            sourceId: source.id,
          });

          let orgId: number | undefined;
          if (counterparty.orgName) {
            const org = await findOrCreateOrganisation({
              name: counterparty.orgName,
              companiesHouseId: counterparty.companyNumber ?? undefined,
              nameScope: "rmfi:counterparty",
              sourceId: source.id,
            });
            orgId = org.id;
          }

          // Title kept as before: older rows without a register id are matched on it (see pipeline step 1b).
          const title = `${entry.category}: ${entry.mpName}`;
          const record = await upsertCanonicalRecord({
            title: title.substring(0, 255),
            summary: entry.description,
            recordType: "interest",
            reviewStatus: "auto_ingested",
            directness: "direct",
            confidenceBand: "medium",
            date: entry.registeredDate ?? undefined,
            amount: counterparty.amount ?? undefined,
            sourceId: source.id,
            rawSourceRowId: rawRowIds[i],
            ...ext,
            personId: person.id,
            organisationId: orgId,
            appgId,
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
    });

    await updateIngestionRunStatus(run.id, {
      status: "completed",
      completedAt: new Date(),
      recordsCreated: created,
      recordsUpdated: updated,
      recordsErrored: errored,
    });

    await touchSourceSuccess(source.id);

    // Declarations no longer in the register stay on the site, marked as no longer listed.
    const retired = await retireUnseenRecords(source.id, startedAt, created + updated);
    if (retired) console.log(`${retired} earlier declarations are no longer in the register (kept, marked as no longer listed).`);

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
