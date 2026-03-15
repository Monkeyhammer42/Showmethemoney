import {
  getOrCreateSource,
  findOrCreatePerson,
  findOrCreateOrganisation,
  fetchAndStoreRaw,
  upsertCanonicalRecord,
  insertDonationDetail,
  linkEntity,
  pool,
} from "../pipeline.js";
import {
  createIngestionRun,
  updateIngestionRunStatus,
  createIngestionRunItem,
} from "@workspace/db/queries";

const EC_API_URL =
  "https://search.electoralcommission.org.uk/api/csv/Donations";

const MAX_ROWS = parseInt(process.env.EC_MAX_ROWS || "100", 10);

const EC_QUERY_PARAMS = new URLSearchParams({
  start: "0",
  rows: String(MAX_ROWS),
  query: "",
  sort: "AcceptedDate",
  order: "desc",
  et: "pp",
  date: "Accepted",
  from: "",
  to: "",
  rq: "RegulatedEntityType:MP",
  prd: "",
  prePoll: "false",
  postPoll: "false",
});

function parseCSVLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        fields.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
  }
  fields.push(current.trim());
  return fields;
}

function parseCSV(text: string): Record<string, string>[] {
  const lines = text.split("\n").filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const headers = parseCSVLine(lines[0]);
  const rows: Record<string, string>[] = [];

  for (let i = 1; i < lines.length; i++) {
    const values = parseCSVLine(lines[i]);
    const row: Record<string, string> = {};
    for (let j = 0; j < headers.length; j++) {
      row[headers[j]] = values[j] ?? "";
    }
    rows.push(row);
  }
  return rows;
}

function parseDate(dateStr: string): Date | undefined {
  if (!dateStr) return undefined;
  const d = new Date(dateStr);
  return isNaN(d.getTime()) ? undefined : d;
}

async function main() {
  console.log("Electoral Commission Donations Importer");
  console.log("========================================");

  const run = await createIngestionRun({});
  await updateIngestionRunStatus(run.id, {
    status: "running",
    startedAt: new Date(),
  });

  try {
    const url = `${EC_API_URL}?${EC_QUERY_PARAMS.toString()}`;
    console.log(`Fetching: ${url}`);
    const response = await fetch(url);

    if (!response.ok) {
      throw new Error(
        `EC API returned ${response.status}: ${response.statusText}`,
      );
    }

    const csvText = await response.text();
    const allRows = parseCSV(csvText);
    const rows = allRows.slice(0, MAX_ROWS);
    console.log(`Parsed ${allRows.length} total rows from EC CSV, processing ${rows.length}`);

    if (rows.length === 0) {
      console.log("No rows to process.");
      await updateIngestionRunStatus(run.id, {
        status: "completed",
        completedAt: new Date(),
      });
      await pool.end();
      return;
    }

    const source = await getOrCreateSource({
      name: "Electoral Commission - Donations Register",
      sourceType: "electoral_commission",
      url: "https://search.electoralcommission.org.uk/",
      excerpt: `Bulk import of ${rows.length} donation records from the Electoral Commission public register.`,
    });

    const rawRows = rows.map((row, i) => ({
      rowIndex: i,
      rawData: JSON.stringify(row),
    }));
    const { rawRowIds } = await fetchAndStoreRaw(source.id, rawRows);

    let created = 0;
    let updated = 0;
    let errored = 0;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      try {
        const recipientName = row["RegulatedEntityName"] || row["Regulated Entity Name"] || "";
        const donorName = row["DonorName"] || row["Donor Name"] || "";
        const valueStr = row["Value"] || row["TotalValue"] || "0";
        const donorStatus = row["DonorStatus"] || row["Donor Status"] || "";
        const acceptedDateStr = row["AcceptedDate"] || row["Accepted Date"] || "";
        const receivedDateStr = row["ReceivedDate"] || row["Received Date"] || "";
        const donationType = row["DonationType"] || row["Donation Type"] || "";

        if (!recipientName || !donorName) {
          await createIngestionRunItem({
            runId: run.id,
            rawRowId: rawRowIds[i],
            rowIndex: i,
            status: "failed",
            errorMessage: "Missing recipient or donor name",
          });
          errored++;
          continue;
        }

        const amount = parseFloat(valueStr.replace(/[£,]/g, "")) || 0;
        const person = await findOrCreatePerson({ name: recipientName });
        const org = await findOrCreateOrganisation({
          name: donorName,
          orgType: donorStatus || undefined,
        });

        const title = `${donationType || "Donation"} from ${donorName} to ${recipientName}`;
        const acceptedDate = parseDate(acceptedDateStr);
        const receivedDate = parseDate(receivedDateStr);

        const record = await upsertCanonicalRecord({
          title,
          summary: `A ${donationType?.toLowerCase() || "donation"} of £${amount.toLocaleString("en-GB", { minimumFractionDigits: 2 })} was recorded from ${donorName} to ${recipientName}, according to Electoral Commission records.`,
          recordType: "donation",
          date: acceptedDate ?? receivedDate,
          amount: amount.toFixed(2),
          reviewStatus: "auto_ingested",
          directness: "direct",
          confidenceBand: "high",
          sourceId: source.id,
          rawSourceRowId: rawRowIds[i],
          personId: person.id,
          organisationId: org.id,
        });

        if (record.isNew) {
          await insertDonationDetail({
            recordId: record.id,
            donorName,
            donorType: donorStatus || undefined,
            amount: amount.toFixed(2),
            receivedDate,
            acceptedDate,
          });
        }

        await linkEntity(record.id, { type: "person", id: person.id });
        await linkEntity(record.id, { type: "organisation", id: org.id });

        await createIngestionRunItem({
          runId: run.id,
          rawRowId: rawRowIds[i],
          rowIndex: i,
          recordId: record.id,
          status: "completed",
        });

        if (record.isNew) created++;
        else updated++;

        if ((i + 1) % 50 === 0) {
          console.log(`  Processed ${i + 1}/${rows.length} rows...`);
        }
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
        console.error(`  Row ${i} failed: ${msg}`);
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
      `\nDone! Created: ${created}, Updated: ${updated}, Errored: ${errored}`,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`Import failed: ${msg}`);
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
  process.exit(1);
});
