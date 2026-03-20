/**
 * Electoral Commission donations CSV ingest. Used by CLI and API-triggered runs.
 * Does not call pool.end() — safe when invoked from the API server.
 */
import {
  getOrCreateSource,
  findOrCreatePerson,
  findOrCreateOrganisation,
  fetchAndStoreRaw,
  upsertCanonicalRecord,
  upsertDonationDetail,
  linkEntity,
} from "./pipeline.js";
import { updateIngestionRunStatus, createIngestionRunItem } from "../queries/ingestion.js";

const EC_API_URL = "https://search.electoralcommission.org.uk/api/csv/Donations";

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
  // EC uses DD/MM/YYYY; new Date() fails on that format
  const m = dateStr.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    const [, day, month, year] = m;
    const d = new Date(parseInt(year!, 10), parseInt(month!, 10) - 1, parseInt(day!, 10));
    return isNaN(d.getTime()) ? undefined : d;
  }
  const d = new Date(dateStr);
  return isNaN(d.getTime()) ? undefined : d;
}

function normKey(k: string): string {
  return k.trim().toLowerCase().replace(/\s+/g, "");
}

function pageSignature(rows: Record<string, string>[]): string {
  if (rows.length === 0) return "empty";
  const first = JSON.stringify(rows[0] ?? {});
  const last = JSON.stringify(rows[rows.length - 1] ?? {});
  return `${rows.length}:${first}:${last}`;
}

export async function runElectoralCommissionIngest(runId: number): Promise<void> {
  await updateIngestionRunStatus(runId, {
    status: "running",
    startedAt: new Date(),
  });

  try {
    const source = await getOrCreateSource({
      name: "Electoral Commission - Donations Register",
      sourceType: "electoral_commission",
      url: "https://search.electoralcommission.org.uk/",
      excerpt:
        "Bulk import of Electoral Commission donations from the public register (paginated).",
    });
    console.log("[EC ingest] Source ready, fetching from EC API...");
    const pageSize = parseInt(process.env.EC_PAGE_SIZE || "5000", 10);
    if (!Number.isFinite(pageSize) || pageSize <= 0) {
      throw new Error(`EC_PAGE_SIZE must be a positive integer (got ${String(process.env.EC_PAGE_SIZE)})`);
    }

    const baseParams = new URLSearchParams({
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

    let start = 0;
    let created = 0;
    let updated = 0;
    let errored = 0;
    const seenPageSignatures = new Set<string>();

    const fetchTimeoutMs = parseInt(process.env.EC_FETCH_TIMEOUT_MS || "60000", 10);
    while (true) {
      const ecQuery = new URLSearchParams(baseParams);
      ecQuery.set("start", String(start));
      ecQuery.set("rows", String(pageSize));

      const url = `${EC_API_URL}?${ecQuery.toString()}`;
      console.log(`[EC ingest] Fetching page start=${start} (timeout ${fetchTimeoutMs}ms)...`);
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), fetchTimeoutMs);
      const response = await fetch(url, { signal: controller.signal });
      clearTimeout(timeoutId);

      if (!response.ok) {
        throw new Error(`EC API returned ${response.status}: ${response.statusText}`);
      }

      const csvText = await response.text();
      const allRows = parseCSV(csvText);
      const rows = allRows;
      console.log(`[EC ingest] Page start=${start}: received ${rows.length} rows`);

      if (rows.length === 0) break;

      const signature = pageSignature(rows);
      if (seenPageSignatures.has(signature)) {
        console.warn(
          `[EC ingest] repeated page detected at start=${start}; stopping pagination to avoid infinite loop`,
        );
        break;
      }
      seenPageSignatures.add(signature);

      const rawRows = rows.map((row, i) => ({
        rowIndex: i,
        rawData: JSON.stringify(row),
      }));
      const { rawRowIds } = await fetchAndStoreRaw(source.id, rawRows);
      console.log(`[EC ingest] Stored raw rows, processing ${rows.length} donations...`);

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        try {
          // Electoral Commission CSV headers can vary in spacing/casing; normalize to compare.
          const normalizedRow: Record<string, string> = {};
          for (const [k, v] of Object.entries(row)) normalizedRow[normKey(k)] = v;

          const recipientName = normalizedRow["regulatedentityname"] || "";
          const donorName = normalizedRow["donorname"] || "";
          const valueStr = normalizedRow["value"] || normalizedRow["totalvalue"] || "0";
          const donorStatus = normalizedRow["donorstatus"] || "";
          const acceptedDateStr = normalizedRow["accepteddate"] || "";
          const receivedDateStr = normalizedRow["receiveddate"] || "";
          const donationType = normalizedRow["donationtype"] || "";

          if (!recipientName || !donorName) {
            await createIngestionRunItem({
              runId,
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

          await upsertDonationDetail({
            recordId: record.id,
            donorName,
            donorType: donorStatus || undefined,
            amount: amount.toFixed(2),
            receivedDate,
            acceptedDate,
          });

          await linkEntity(record.id, { type: "person", id: person.id });
          await linkEntity(record.id, { type: "organisation", id: org.id });

          await createIngestionRunItem({
            runId,
            rawRowId: rawRowIds[i],
            rowIndex: i,
            recordId: record.id,
            status: "completed",
          });

          if (record.isNew) created++;
          else updated++;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          await createIngestionRunItem({
            runId,
            rawRowId: rawRowIds[i],
            rowIndex: i,
            status: "failed",
            errorMessage: msg,
          });
          errored++;
        }
      }

      // If we got fewer than a full page, we reached the end.
      if (rows.length < pageSize) break;
      start += rows.length;
      console.log(`[EC ingest] Page done. Total so far: created=${created} updated=${updated} errored=${errored}`);
    }

    await updateIngestionRunStatus(runId, {
      status: "completed",
      completedAt: new Date(),
      recordsCreated: created,
      recordsUpdated: updated,
      recordsErrored: errored,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await updateIngestionRunStatus(runId, {
      status: "failed",
      completedAt: new Date(),
      errorMessage: msg,
    });
    throw err;
  }
}
