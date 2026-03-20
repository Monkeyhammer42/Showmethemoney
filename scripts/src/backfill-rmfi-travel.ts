/**
 * Backfill: Convert existing interest records (miscategorised as interests)
 * into travel records using stored raw data. No fetch required.
 *
 * Run: pnpm --filter @workspace/scripts backfill:rmfi-travel
 */
import { db, pool } from "@workspace/db";
import { records, sources, sourceRecordsRaw, interestDetails, travelDetails } from "@workspace/db/schema";
import { eq, and, inArray, sql } from "drizzle-orm";
import { extractAmountFromText } from "@workspace/db/extract-amount";

const TRAVEL_CATEGORY = "Visits outside the UK";

type OldRawEntry = {
  mpName?: string;
  category?: string;
  description?: string;
  registeredDate?: string | null;
};

type ApiInterest = {
  category?: { name?: string | null } | null;
  fields?: Array<{ name?: string | null; value?: unknown; values?: unknown[][] }>;
};

function getFieldValue(fields: ApiInterest["fields"], name: string): string | null {
  if (!fields) return null;
  const f = fields.find((x) => x.name === name);
  if (!f || f.value == null) return null;
  return String(f.value).trim() || null;
}

function getFieldValues(fields: ApiInterest["fields"], name: string): Record<string, unknown>[] {
  if (!fields) return [];
  const f = fields.find((x) => x.name === name);
  if (!f?.values || !Array.isArray(f.values)) return [];
  const out: Record<string, unknown>[] = [];
  for (const group of f.values) {
    if (!Array.isArray(group)) continue;
    const obj: Record<string, unknown> = {};
    for (const item of group) {
      const row = item as { name?: string; value?: unknown };
      if (row?.name != null && row.value != null) {
        obj[row.name] = row.value;
      }
    }
    if (Object.keys(obj).length > 0) out.push(obj);
  }
  return out;
}

async function main() {
  console.log("RMFI Travel Backfill: Convert interest → travel (using stored raw data)");
  console.log("========================================================================");

  const rmfiSources = await db
    .select({ id: sources.id, name: sources.name })
    .from(sources)
    .where(
      sql`${sources.url} LIKE '%interests-api.parliament.uk%' OR ${sources.name} ILIKE '%Register of Members%Financial Interests%'`
    );

  if (rmfiSources.length === 0) {
    console.log("No RMFI source found. Run the RMFI importer first (or seed has different source name).");
    await pool.end();
    return;
  }

  const sourceIds = rmfiSources.map((s) => s.id);
  console.log(`Found ${sourceIds.length} RMFI source(s): ${rmfiSources.map((s) => s.name).join(", ")}`);

  const interestRecords = await db
    .select({
      id: records.id,
      title: records.title,
      summary: records.summary,
      amount: records.amount,
      date: records.date,
      rawSourceRowId: records.rawSourceRowId,
      personId: records.personId,
      organisationId: records.organisationId,
    })
    .from(records)
    .where(and(inArray(records.sourceId, sourceIds), eq(records.recordType, "interest")));

  console.log(`Found ${interestRecords.length} interest records from RMFI source(s)`);

  let converted = 0;
  let skipped = 0;

  for (const rec of interestRecords) {
    let isTravel = false;
    let destination = "Overseas";
    let purpose = rec.summary ?? rec.title;
    let cost: string | null = rec.amount;
    let sponsor = "Unknown";
    let travelDates = "Date not specified";

    if (rec.rawSourceRowId) {
      const rawRows = await db
        .select({ rawData: sourceRecordsRaw.rawData })
        .from(sourceRecordsRaw)
        .where(eq(sourceRecordsRaw.id, rec.rawSourceRowId))
        .limit(1);

      if (rawRows[0]?.rawData) {
        try {
          const parsed = JSON.parse(rawRows[0].rawData) as OldRawEntry | ApiInterest;

          if ("category" in parsed && typeof parsed.category === "string") {
            isTravel = parsed.category === TRAVEL_CATEGORY;
          } else if ("category" in parsed && parsed.category && typeof parsed.category === "object") {
            const catName = (parsed.category as { name?: string }).name;
            isTravel = catName === TRAVEL_CATEGORY;
          }

          if (isTravel && "fields" in parsed && Array.isArray(parsed.fields)) {
            const apiInterest = parsed as ApiInterest;
            const fields = apiInterest.fields ?? [];
            purpose = getFieldValue(fields, "Purpose") ?? purpose;
            const startDate = getFieldValue(fields, "StartDate");
            const endDate = getFieldValue(fields, "EndDate");
            travelDates = [startDate, endDate].filter(Boolean).join(" – ") || travelDates;

            const visitLocs = getFieldValues(fields, "VisitLocations");
            const parts: string[] = [];
            for (const loc of visitLocs) {
              const country = loc.Country ? String(loc.Country) : "";
              const dest = loc.Destination ? String(loc.Destination) : "";
              if (country) parts.push(dest ? `${dest}, ${country}` : country);
            }
            if (parts.length > 0) destination = parts.join("; ");

            const donors = getFieldValues(fields, "Donors");
            if (donors.length > 0) {
              const first = donors[0];
              if (first.Name) sponsor = String(first.Name).substring(0, 200);
              if (first.Value) cost = String(first.Value);
            }
          } else if (isTravel && "description" in parsed) {
            const desc = (parsed as OldRawEntry).description ?? "";
            if (!cost) cost = extractAmountFromText(desc);
            if (desc.length > 0 && desc.length < 500) purpose = desc;
          }
        } catch {
          // Raw parse failed, fall back to title match
        }
      }
    }

    if (!isTravel && rec.title.startsWith(`${TRAVEL_CATEGORY}:`)) {
      isTravel = true;
      const desc = rec.summary ?? rec.title;
      if (!cost) cost = extractAmountFromText(desc);
    }

    if (!isTravel) {
      skipped++;
      continue;
    }

    await db
      .update(records)
      .set({
        recordType: "travel",
        amount: cost ?? null,
        updatedAt: new Date(),
      })
      .where(eq(records.id, rec.id));

    const existingTravel = await db
      .select({ id: travelDetails.id })
      .from(travelDetails)
      .where(eq(travelDetails.recordId, rec.id))
      .limit(1);

    if (existingTravel.length > 0) {
      await db
        .update(travelDetails)
        .set({
          destination,
          purpose: purpose?.substring(0, 500) ?? null,
          cost: cost ?? null,
          sponsor: sponsor.substring(0, 255),
          travelDates: travelDates.substring(0, 100),
        })
        .where(eq(travelDetails.recordId, rec.id));
    } else {
      await db.insert(travelDetails).values({
        recordId: rec.id,
        destination,
        purpose: purpose?.substring(0, 500) ?? null,
        cost: cost ?? null,
        sponsor: sponsor.substring(0, 255),
        travelDates: travelDates.substring(0, 100),
      });
    }

    await db.delete(interestDetails).where(eq(interestDetails.recordId, rec.id));
    converted++;
    if (converted % 50 === 0) console.log(`  Converted ${converted}...`);
  }

  console.log(`\nDone. Converted ${converted} interest → travel, skipped ${skipped} (not travel category).`);
  await pool.end();
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
