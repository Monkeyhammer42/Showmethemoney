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
  touchSourceSuccess,
  convertEcRecipientPersonToOrganisation,
  forEachConcurrent,
  importConcurrency,
  pool,
} from "./pipeline.js";
import { extractEcRefFromEcCsvRow } from "./ecRef.js";
import { parseCSV, isIndividualRecipient } from "./ecParse.js";

export { parseCSV, isIndividualRecipient };
import { updateIngestionRunStatus, createIngestionRunItem } from "../queries/ingestion.js";

const EC_API_URL = "https://search.electoralcommission.org.uk/api/csv/Donations";

const TITLES = new Set(["the", "rt", "hon", "right", "honourable", "dr", "mr", "mrs", "ms", "miss", "mx", "sir", "dame", "lord", "lady", "baroness", "baron", "professor", "prof", "mp", "msp", "ms", "mla", "ma", "qc", "kc", "obe", "cbe", "mbe", "kbe", "dbe", "pc", "frs", "phd", "cllr", "councillor", "rev", "revd"]);
/** "The Rt Hon Dr Liam Fox MP" -> "liam fox". Used only to suggest a link, never to merge pages. */
export function plainPersonName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z' -]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !TITLES.has(w.replace(/'/g, "")))
    .join(" ");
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

function formatDateDDMMYYYY(d: Date): string {
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function dateMinusOneDay(d: Date): Date {
  const x = new Date(d);
  x.setDate(x.getDate() - 1);
  return x;
}

function normKey(k: string): string {
  return k.trim().toLowerCase().replace(/\s+/g, "");
}

function isIndividualDonorStatus(status: string): boolean {
  const s = (status || "").trim().toLowerCase();
  return s === "individual" || s.startsWith("individual ");
}

/** org_type given to donors the Commission lists as individuals. Shown as "Individual donor". */
export const INDIVIDUAL_DONOR_TYPE = "Individual donor";

/**
 * Donations saved before individual donors had pages: give each Commission donor ID a page and
 * link its donations to it. Matching is on the donor ID only. Runs until nothing is left to link.
 */
export async function linkIndividualDonors(sourceId: number): Promise<void> {
  const { rows } = await pool.query<{ donor_id: string; donor_name: string }>(`
    select distinct on (rr.raw_data::jsonb->>'DonorId') rr.raw_data::jsonb->>'DonorId' as donor_id, d.donor_name
    from records r
    join donation_details d on d.record_id = r.id
    join source_records_raw rr on rr.id = r.raw_source_row_id
    where r.record_type = 'donation' and r.organisation_id is null
      and lower(coalesce(d.donor_type, '')) like 'individual%'
      and coalesce(rr.raw_data::jsonb->>'DonorId', '') <> ''
    order by rr.raw_data::jsonb->>'DonorId', r.date desc nulls last`);
  if (!rows.length) return;
  console.log(`[EC ingest] Giving ${rows.length} individual donors a page...`);
  let done = 0;
  await forEachConcurrent(rows, importConcurrency(), async (row) => {
    const org = await findOrCreateOrganisation({
      name: row.donor_name,
      orgType: INDIVIDUAL_DONOR_TYPE,
      ids: [{ type: "ec_donor_id", value: row.donor_id.trim() }],
      nameScope: "electoral_commission:donor",
      sourceId,
    });
    await pool.query(
      `update records r set organisation_id = $1, updated_at = now()
       from source_records_raw rr, donation_details d
       where rr.id = r.raw_source_row_id and d.record_id = r.id and r.record_type = 'donation'
         and r.organisation_id is null and lower(coalesce(d.donor_type, '')) like 'individual%'
         and trim(rr.raw_data::jsonb->>'DonorId') = $2`,
      [org.id, row.donor_id.trim()],
    );
    if (++done % 500 === 0) console.log(`[EC ingest] ${done}/${rows.length} individual donors linked`);
  });
  console.log(`[EC ingest] ${done} individual donors linked`);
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
    // Older summaries read "A cash of £…"; reword them the same way as new ones.
    const reworded = await pool.query(`
      update records set summary = regexp_replace(summary,
        '^A ([a-z ]+) of £([0-9.,]+) was recorded from (.*), according to Electoral Commission records\\.$',
        'Electoral Commission records show a donation of £\\2 (type: \\1) from \\3.')
      where record_type = 'donation' and summary ~ '^A [a-z ]+ of £[0-9.,]+ was recorded from '`);
    if (reworded.rowCount) console.log(`[EC ingest] ${reworded.rowCount} donation summaries reworded`);
    const size = await pool.query(`select pg_size_pretty(pg_database_size(current_database())) as s`);
    console.log(`[EC ingest] Database size before this run: ${size.rows[0]?.s}`);
    await linkIndividualDonors(source.id);
    console.log("[EC ingest] Source ready, fetching from EC API...");
    const pageSize = parseInt(process.env.EC_PAGE_SIZE || "5000", 10);
    if (!Number.isFinite(pageSize) || pageSize <= 0) {
      throw new Error(`EC_PAGE_SIZE must be a positive integer (got ${String(process.env.EC_PAGE_SIZE)})`);
    }

    // The same options the Commission's own search page uses by default. Earlier versions asked for
    // parties only and switched "postPoll" off, which left out most donations before mid-2015 and every
    // donation to MPs, other office holders, local party associations and campaigners.
    const ENTITY_TYPES = (process.env.EC_ENTITY_TYPES || "pp,ppm,tp,perpar,rd").split(",").map((x) => x.trim()).filter(Boolean);
    const baseParams = new URLSearchParams({
      query: "",
      sort: "AcceptedDate",
      order: "desc",
      prePoll: "false",
      postPoll: "true",
    });
    for (const et of ENTITY_TYPES) baseParams.append("et", et);

    // Optional: only import donations from EC_FROM_DATE (YYYY-MM-DD). The register starts in 2001.
    const fromDateRaw = (process.env.EC_FROM_DATE || "").trim() || "2001-01-01";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDateRaw) || Number.isNaN(new Date(fromDateRaw + "T00:00:00Z").getTime())) {
      throw new Error(`EC_FROM_DATE must look like 2019-01-01 (got ${fromDateRaw})`);
    }
    const fromDate = new Date(fromDateRaw + "T00:00:00Z");
    console.log(`[EC ingest] Donations accepted or received on or after ${fromDateRaw}; entity types ${ENTITY_TYPES.join(", ")}`);

    // Stop adding before the database gets too big (the hosting plan has a size limit).
    const maxDbBytes = Number(process.env.EC_MAX_DB_MB ?? 450) * 1e6;
    const dbBytes = async () => Number((await pool.query(`select pg_database_size(current_database()) as b`)).rows[0]?.b ?? 0);

    const fullRefresh = (process.env.EC_FULL_REFRESH ?? "").toLowerCase() === "true";
    const budgetMs = Number(process.env.EC_TIME_BUDGET_MIN ?? 120) * 60000;
    const startedAtMs = Date.now();
    let stoppedForTime = false;
    let stoppedForSize = false;
    let skipped = 0;
    let start = 0;
    let created = 0;
    let updated = 0;
    let errored = 0;
    const seenDonationKeys = new Set<string>();
    const convertedRecipientIds = new Map<string, Promise<number | null>>();
    const repeatedPageBreak = false;

    const fetchTimeoutMs = parseInt(process.env.EC_FETCH_TIMEOUT_MS || "90000", 10);
    const getCsv = async (params: URLSearchParams): Promise<Record<string, string>[]> => {
      const url = `${EC_API_URL}?${params.toString()}`;
      let lastErr: unknown = null;
      for (let attempt = 1; attempt <= 3; attempt++) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), fetchTimeoutMs);
        try {
          const response = await fetch(url, { signal: controller.signal });
          if (!response.ok) throw new Error(`EC API returned ${response.status}: ${response.statusText}`);
          return parseCSV(await response.text());
        } catch (e) {
          lastErr = e;
          console.log(`[EC ingest] Attempt ${attempt} failed (${(e as Error).message})`);
        } finally {
          clearTimeout(timeoutId);
        }
      }
      throw lastErr instanceof Error ? lastErr : new Error("EC API did not answer");
    };

    // Donations to MPs: the Commission gives a name and its own ID, not Parliament's member number.
    // A donation is linked to an MP's page when exactly one MP on the site has the same name once titles
    // are taken off. Those links are marked as matched by name only ("inferred").
    const mpByName = new Map<string, number[]>();
    for (const r of (await pool.query(`select id, name from people where parliament_member_id is not null`)).rows as { id: number; name: string }[]) {
      const k = plainPersonName(r.name);
      if (!k) continue;
      mpByName.set(k, [...(mpByName.get(k) ?? []), r.id]);
    }
    const mpMatch = (name: string): number | null => {
      const ids = mpByName.get(plainPersonName(name));
      return ids && ids.length === 1 ? ids[0]! : null;
    };

    // One year at a time, newest first. Asking for everything at once takes longer than the
    // register's web server allows. Each year is asked for by date accepted and by date received,
    // because some entries (for example weekly reports during elections) have no accepted date.
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    const windows: { from: string; to: string }[] = [];
    for (let y = new Date().getUTCFullYear(); y >= fromDate.getUTCFullYear(); y--) {
      const f = new Date(Date.UTC(y, 0, 1));
      windows.push({ from: fmt(f < fromDate ? fromDate : f), to: `${y}-12-31` });
    }

    for (const w of windows) {
      const byRef = new Map<string, Record<string, string>>();
      const noRef: Record<string, string>[] = [];
      for (const dateMode of ["Accepted", "Received"]) {
        const q = new URLSearchParams(baseParams);
        q.set("date", dateMode);
        q.set("from", w.from);
        q.set("to", w.to);
        q.set("start", "0");
        q.set("rows", "1000000");
        for (const r of await getCsv(q)) {
          const ref = (r["ECRef"] ?? r["ecref"] ?? "").trim();
          if (!ref) noRef.push(r);
          else if (!byRef.has(ref)) byRef.set(ref, r);
        }
      }
      const pageRows = [...byRef.values(), ...noRef];
      console.log(`[EC ingest] ${w.from} to ${w.to}: ${pageRows.length} entries in the register`);
      if (pageRows.length === 0) continue;
      if (Date.now() - startedAtMs > budgetMs) {
        stoppedForTime = true;
        break;
      }
      if ((await dbBytes()) > maxDbBytes) {
        stoppedForSize = true;
        console.log(`[EC ingest] Database is over ${maxDbBytes / 1e6} MB; stopping so it stays within the plan's limit.`);
        break;
      }

      // Donations already on the site are skipped: register entries do not change once published,
      // and re-saving every one each week is what made this step take hours.
      // Set EC_FULL_REFRESH=true to re-save everything.
      let rows = pageRows;
      if (!fullRefresh) {
        const refs = pageRows.map((r) => {
          const n: Record<string, string> = {};
          for (const [k, v] of Object.entries(r)) n[normKey(k)] = v;
          return extractEcRefFromEcCsvRow(n);
        });
        const wanted = [...new Set(refs.filter((x): x is string => !!x))];
        const have = new Set<string>();
        if (wanted.length) {
          const found = await pool.query(
            `select coalesce(external_id, ec_ref) as ref from records
              where source_id = $1 and record_type = 'donation'
                and ((external_id_type = 'electoral_commission_ref' and external_id = any($2::text[])) or ec_ref = any($2::text[]))`,
            [source.id, wanted],
          );
          for (const r of found.rows) have.add(String(r.ref));
        }
        rows = pageRows.filter((_, i) => !refs[i] || !have.has(refs[i]!));
        skipped += pageRows.length - rows.length;
        console.log(`[EC ingest] ${pageRows.length - rows.length} already on the site, ${rows.length} to add`);
      }

      if (rows.length === 0) continue;

      const rawRows = rows.map((row, i) => ({
        rowIndex: i,
        rawData: JSON.stringify(row),
      }));
      const { rawRowIds } = await fetchAndStoreRaw(source.id, rawRows);
      console.log(`[EC ingest] Stored raw rows, processing ${rows.length} donations...`);

      await forEachConcurrent(rows, importConcurrency(), async (row, i) => {
        try {
          // Electoral Commission CSV headers can vary in spacing/casing; normalize to compare.
          const normalizedRow: Record<string, string> = {};
          for (const [k, v] of Object.entries(row)) normalizedRow[normKey(k)] = v;

          const recipientName = normalizedRow["regulatedentityname"] || "";
          const donorStatusRaw = normalizedRow["donorstatus"] || "";
          // Some register rows have no donor name (e.g. "Unidentifiable Donor", or an impermissible
          // donor whose name is withheld). Keep them with a data-gap label and link no donor entity.
          const donorUnidentified = !(normalizedRow["donorname"] || "").trim();
          const donorName = donorUnidentified
            ? /unidentifiable/i.test(donorStatusRaw)
              ? "Unidentifiable donor (name not publicly available)"
              : "Donor name not publicly available"
            : normalizedRow["donorname"] || "";
          const valueStr = normalizedRow["value"] || normalizedRow["totalvalue"] || "0";
          const donorStatus = normalizedRow["donorstatus"] || "";
          const acceptedDateStr = normalizedRow["accepteddate"] || "";
          const receivedDateStr = normalizedRow["receiveddate"] || "";
          const donationType = normalizedRow["donationtype"] || "";
          const ecRef = extractEcRefFromEcCsvRow(normalizedRow);

          if (!recipientName || !donorName) {
            await createIngestionRunItem({
              runId,
              rawRowId: rawRowIds[i],
              rowIndex: i,
              rawData: JSON.stringify(row),
              status: "failed",
              errorMessage: "Missing recipient or donor name",
            });
            errored++;
            return;
          }

          const amount = parseFloat(valueStr.replace(/[£,]/g, "")) || 0;
          const donationKey = [
            ecRef ?? "",
            recipientName.toLowerCase(),
            donorName.toLowerCase(),
            amount.toFixed(2),
            acceptedDateStr,
            receivedDateStr,
            donationType.toLowerCase(),
          ].join("|");
          if (seenDonationKeys.has(donationKey)) {
            return;
          }
          seenDonationKeys.add(donationKey);
          const regulatedEntityId = (normalizedRow["regulatedentityid"] || "").trim();
          const donorId = (normalizedRow["donorid"] || "").trim();
          const companyRegNo = (normalizedRow["companyregistrationnumber"] || "").trim();
          const recipientEntityType = (normalizedRow["regulatedentitytype"] || "").trim();
          const recipientDoneeType = (normalizedRow["regulateddoneetype"] || "").trim();
          const recipientIsIndividual = isIndividualRecipient(recipientEntityType, recipientDoneeType);
          let person: { id: number } | null = null;
          let recipientOrg: { id: number } | null = null;
          let byNameOnly = false;
          const mpId = recipientIsIndividual && /^MP\b/i.test(recipientDoneeType) ? mpMatch(recipientName) : null;
          if (mpId != null) {
            person = { id: mpId };
            byNameOnly = true;
          } else if (recipientIsIndividual) {
            person = await findOrCreatePerson({
              name: recipientName,
              ids: regulatedEntityId ? [{ type: "ec_regulated_entity_id", value: regulatedEntityId }] : [],
              nameScope: "electoral_commission:recipient",
              sourceId: source.id,
            });
          } else {
            const recipientOrgType = recipientDoneeType || recipientEntityType || undefined;
            if (regulatedEntityId) {
              // Earlier versions saved parties etc. as people — fix those in place (once per
              // recipient; rows processed in parallel wait for the same conversion).
              let conversion = convertedRecipientIds.get(regulatedEntityId);
              if (!conversion) {
                conversion = convertEcRecipientPersonToOrganisation(regulatedEntityId, recipientOrgType);
                convertedRecipientIds.set(regulatedEntityId, conversion);
              }
              await conversion;
            }
            recipientOrg = await findOrCreateOrganisation({
              name: recipientName,
              orgType: recipientOrgType,
              ids: regulatedEntityId ? [{ type: "ec_regulated_entity_id", value: regulatedEntityId }] : [],
              nameScope: "electoral_commission:recipient",
              sourceId: source.id,
            });
          }
          const donorIsIndividual = isIndividualDonorStatus(donorStatus);
          // Individual donors get a page keyed on the Commission's own donor ID (never on the name),
          // so their donations can be followed. Without a donor ID they stay as text only.
          const org = donorUnidentified || (donorIsIndividual && !donorId)
            ? null
            : await findOrCreateOrganisation({
                name: donorName,
                orgType: donorIsIndividual ? INDIVIDUAL_DONOR_TYPE : donorStatus || undefined,
                companiesHouseId: companyRegNo || undefined,
                ids: donorId ? [{ type: "ec_donor_id", value: donorId }] : [],
                nameScope: "electoral_commission:donor",
                sourceId: source.id,
              });

          const title = `${donationType || "Donation"} from ${donorName} to ${recipientName}`;
          const acceptedDate = parseDate(acceptedDateStr);
          const receivedDate = parseDate(receivedDateStr);

          const record = await upsertCanonicalRecord({
            title,
            summary: `Electoral Commission records show a donation of £${amount.toLocaleString("en-GB", { minimumFractionDigits: 2 })}${donationType ? ` (type: ${donationType.toLowerCase()})` : ""} from ${donorName} to ${recipientName}.`,
            recordType: "donation",
            date: acceptedDate ?? receivedDate,
            amount: amount.toFixed(2),
            reviewStatus: "auto_ingested",
            directness: byNameOnly ? "inferred" : "direct",
            confidenceBand: byNameOnly ? "medium" : "high",
            sourceId: source.id,
            rawSourceRowId: rawRowIds[i],
            ecRef,
            parseVersion: "ec_v1",
            personId: person?.id,
            organisationId: org?.id ?? undefined,
            recipientOrganisationId: recipientOrg?.id ?? null,
          });

          await upsertDonationDetail({
            recordId: record.id,
            donorName,
            donorType: donorStatus || undefined,
            amount: amount.toFixed(2),
            receivedDate,
            acceptedDate,
          });

          if (person) await linkEntity(record.id, { type: "person", id: person.id });
          if (org?.id) {
            await linkEntity(record.id, { type: "organisation", id: org.id });
          }

          await createIngestionRunItem({
            runId,
            rawRowId: rawRowIds[i],
            rowIndex: i,
            recordId: record.id,
            status: "completed",
          });

          if (record.isNew) created++;
          else updated++;
          if ((i + 1) % 1000 === 0) {
            console.log(
              `[EC ingest] Progress ${i + 1}/${rows.length} on page(start=${start}) created=${created} updated=${updated} errored=${errored}`,
            );
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          await createIngestionRunItem({
            runId,
            rawRowId: rawRowIds[i],
            rowIndex: i,
            rawData: JSON.stringify(row),
            status: "failed",
            errorMessage: msg,
          });
          errored++;
        }
      });

      console.log(`[EC ingest] ${w.from.slice(0, 4)} done. Total so far: created=${created} updated=${updated} errored=${errored}`);
      if (Date.now() - startedAtMs > budgetMs) {
        stoppedForTime = true;
        console.log(`[EC ingest] Time limit reached; the next run carries on (donations already saved are skipped).`);
        break;
      }
    }

    await updateIngestionRunStatus(runId, {
      status: "completed",
      completedAt: new Date(),
      recordsCreated: created,
      recordsUpdated: updated,
      recordsErrored: errored,
      errorMessage: stoppedForSize
        ? "Stopped because the database reached EC_MAX_DB_MB; donations already saved are kept."
        : stoppedForTime
        ? "Stopped at the time limit; the next run continues (donations already saved are skipped)."
        : repeatedPageBreak
          ? "Warning: pagination repeated pages; import completed with date-cursor fallback/early stop."
          : undefined,
    });
    console.log(`[EC ingest] Done: created=${created} updated=${updated} skipped (already saved)=${skipped} errored=${errored}`);
    await touchSourceSuccess(source.id);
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
