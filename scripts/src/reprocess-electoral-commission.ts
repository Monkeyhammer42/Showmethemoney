import { db, sourceRecordsRaw, sources } from "@workspace/db";
import { and, desc, eq } from "drizzle-orm";
import { createIngestionRun, updateIngestionRunStatus, createIngestionRunItem } from "@workspace/db/queries";
import {
  findOrCreateOrganisation,
  findOrCreatePerson,
  upsertCanonicalRecord,
  upsertDonationDetail,
  pool,
} from "./pipeline.js";

function normKey(k: string): string {
  return k.trim().toLowerCase().replace(/\s+/g, "");
}

function isIndividualDonorStatus(status: string): boolean {
  const s = (status || "").trim().toLowerCase();
  return s === "individual" || s.startsWith("individual ");
}

function parseDate(dateStr: string): Date | undefined {
  if (!dateStr) return undefined;
  const m = dateStr.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    const [, day, month, year] = m;
    const d = new Date(parseInt(year!, 10), parseInt(month!, 10) - 1, parseInt(day!, 10));
    return Number.isNaN(d.getTime()) ? undefined : d;
  }
  const d = new Date(dateStr);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

async function getLatestEcSourceId(): Promise<number | null> {
  const rows = await db
    .select({ id: sources.id })
    .from(sources)
    .where(eq(sources.sourceType, "electoral_commission"))
    .orderBy(desc(sources.updatedAt))
    .limit(1);
  return rows[0]?.id ?? null;
}

async function main() {
  const dryRun = ["1", "true", "yes"].includes(
    (process.env.REPROCESS_DRY_RUN ?? "").toLowerCase(),
  );
  const sourceIdFromEnv = process.env.REPROCESS_SOURCE_ID ? Number(process.env.REPROCESS_SOURCE_ID) : null;
  const sourceId = Number.isFinite(sourceIdFromEnv) && sourceIdFromEnv != null ? sourceIdFromEnv : await getLatestEcSourceId();
  if (!sourceId) {
    throw new Error("No electoral_commission source found. Run import:ec first.");
  }

  const run = dryRun ? null : await createIngestionRun({ sourceId });
  if (run) {
    await updateIngestionRunStatus(run.id, { status: "running", startedAt: new Date() });
  }

  const batchSize = Number(process.env.REPROCESS_BATCH_SIZE ?? 2000);
  let offset = 0;
  let created = 0;
  let updated = 0;
  let errored = 0;
  let processed = 0;
  let skippedDuplicates = 0;
  const seenDonationKeys = new Set<string>();

  console.log("Reprocess EC from raw rows");
  console.log("==========================");
  console.log(`sourceId=${sourceId} batchSize=${batchSize} dryRun=${dryRun ? "on" : "off"}`);

  try {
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
            if (run) {
              await createIngestionRunItem({
                runId: run.id,
                rawRowId: row.id,
                rowIndex: row.rowIndex ?? null,
                status: "failed",
                errorMessage: "Missing raw JSON",
              });
            }
            continue;
          }

          const parsed = JSON.parse(row.rawData) as Record<string, string>;
          const normalizedRow: Record<string, string> = {};
          for (const [k, v] of Object.entries(parsed)) normalizedRow[normKey(k)] = v;

          const recipientName = normalizedRow["regulatedentityname"] || "";
          const donorName = normalizedRow["donorname"] || "";
          const valueStr = normalizedRow["value"] || normalizedRow["totalvalue"] || "0";
          const donorStatus = normalizedRow["donorstatus"] || "";
          const acceptedDateStr = normalizedRow["accepteddate"] || "";
          const receivedDateStr = normalizedRow["receiveddate"] || "";
          const donationType = normalizedRow["donationtype"] || "";

          if (!recipientName || !donorName) {
            errored++;
            if (run) {
              await createIngestionRunItem({
                runId: run.id,
                rawRowId: row.id,
                rowIndex: row.rowIndex ?? null,
                status: "failed",
                errorMessage: "Missing recipient or donor name",
              });
            }
            continue;
          }

          const amount = parseFloat(valueStr.replace(/[£,]/g, "")) || 0;
          const donationKey = [
            recipientName.toLowerCase(),
            donorName.toLowerCase(),
            amount.toFixed(2),
            acceptedDateStr,
            receivedDateStr,
            donationType.toLowerCase(),
          ].join("|");
          if (seenDonationKeys.has(donationKey)) {
            skippedDuplicates++;
            continue;
          }
          seenDonationKeys.add(donationKey);

          if (dryRun) {
            processed++;
            continue;
          }

          const regulatedEntityId = (normalizedRow["regulatedentityid"] || "").trim();
          const donorId = (normalizedRow["donorid"] || "").trim();
          const companyRegNo = (normalizedRow["companyregistrationnumber"] || "").trim();
          const person = await findOrCreatePerson({
            name: recipientName,
            ids: regulatedEntityId ? [{ type: "ec_regulated_entity_id", value: regulatedEntityId }] : [],
            nameScope: "electoral_commission:recipient",
            sourceId,
          });
          const donorIsIndividual = isIndividualDonorStatus(donorStatus);
          const org = donorIsIndividual
            ? null
            : await findOrCreateOrganisation({
                name: donorName,
                orgType: donorStatus || undefined,
                companiesHouseId: companyRegNo || undefined,
                ids: donorId ? [{ type: "ec_donor_id", value: donorId }] : [],
                nameScope: "electoral_commission:donor",
                sourceId,
              });

          const acceptedDate = parseDate(acceptedDateStr);
          const receivedDate = parseDate(receivedDateStr);
          const title = `${donationType || "Donation"} from ${donorName} to ${recipientName}`;

          const record = await upsertCanonicalRecord({
            title,
            summary: `A ${donationType?.toLowerCase() || "donation"} of £${amount.toLocaleString("en-GB", { minimumFractionDigits: 2 })} was recorded from ${donorName} to ${recipientName}, according to Electoral Commission records.`,
            recordType: "donation",
            date: acceptedDate ?? receivedDate,
            amount: amount.toFixed(2),
            reviewStatus: "auto_ingested",
            directness: "direct",
            confidenceBand: "high",
            sourceId,
            rawSourceRowId: row.id,
            personId: person.id,
            organisationId: org?.id ?? undefined,
          });

          await upsertDonationDetail({
            recordId: record.id,
            donorName,
            donorType: donorStatus || undefined,
            amount: amount.toFixed(2),
            receivedDate,
            acceptedDate,
          });

          if (record.isNew) created++;
          else updated++;
          processed++;

          await createIngestionRunItem({
            runId: run!.id,
            rawRowId: row.id,
            rowIndex: row.rowIndex ?? null,
            recordId: record.id,
            status: "completed",
          });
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
      console.log(`[reprocess:ec] processed=${processed} created=${created} updated=${updated} errored=${errored}`);
    }

    if (run) {
      await updateIngestionRunStatus(run.id, {
        status: "completed",
        completedAt: new Date(),
        recordsCreated: created,
        recordsUpdated: updated,
        recordsErrored: errored,
      });
      console.log(`Done. processed=${processed} created=${created} updated=${updated} errored=${errored} duplicates=${skippedDuplicates}`);
    } else {
      console.log(
        `Dry run complete. processed=${processed} potentialDuplicates=${skippedDuplicates} errored=${errored}`,
      );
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
  console.error("EC reprocess failed:", err);
  process.exit(1);
});

