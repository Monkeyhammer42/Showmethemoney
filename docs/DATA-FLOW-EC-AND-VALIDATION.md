# Data flow: Electoral Commission donations, deduplication, and validation

This document explains **where data comes from**, **which database fields are filled**, **how rows are matched to avoid duplicates**, and **how to validate / flag problems**. It exists so the EC pipeline is understandable without reading every importer file.

**Other importers** (Parliament members, RMFI, APPG, local councils, local members, planning) are described in [DATA-FLOW-ALL-IMPORTERS.md](./DATA-FLOW-ALL-IMPORTERS.md).

---

## 1. Layers of storage (all sources)

| Layer | Table / object | Purpose |
|--------|------------------|--------|
| **Source** | `sources` | One row per logical feed (e.g. “Electoral Commission – Donations Register”). `source_type` = `electoral_commission`. |
| **Raw line** | `source_records_raw` | Every imported CSV/API line is stored as JSON text (`raw_data`) with `source_id` + `row_index`. Immutable provenance. |
| **Canonical record** | `records` | One “fact” row shown in the app: title, type, amount, dates, links to person/org, **`ec_ref`** (register reference when known), `raw_source_row_id` → raw row. |
| **Typed detail** | `donation_details`, `interest_details`, … | Type-specific columns (donor name, dates, etc.). |

**Rule of thumb:** `records` is what users see; `source_records_raw` is the audit trail; `ec_ref` is the **business key** for EC donations when we can read it from the CSV.

---

## 2. Electoral Commission (EC) donations — end-to-end

### 2.1 Where data is fetched

- **URL:** `https://search.electoralcommission.org.uk/api/csv/Donations` (CSV over HTTP).
- **Code:** `lib/db/src/ingestion/electoralCommissionIngest.ts`.
- **Trigger:** CLI (`import:ec`), full import, or API-driven ingestion runs.

### 2.2 Parsing steps (in order)

1. **HTTP** returns CSV text.
2. **`parseCSV`** splits into header + rows; each row becomes `Record<string, string>` with **original** header keys.
3. **Normalization for lookups:** each key is passed through `normKey`: lowercase, trim, spaces removed → e.g. `RegulatedEntityName` → `regulatedentityname`.
4. **Fields read from each row** (normalized keys):

   | Normalized key(s) | Filled into |
   |---------------------|-------------|
   | `regulatedentityname` | Recipient → `findOrCreatePerson` → `records.person_id` |
   | `donorname` | Donor → person or org → `records.organisation_id` (if not individual) |
   | `value` / `totalvalue` | Amount → `records.amount`, `donation_details.amount` |
   | `donorstatus` | `donation_details.donor_type` |
   | `accepteddate`, `receiveddate` | Parsed DD/MM/YYYY → `records.date`, donation detail dates |
   | `donationtype` | Title / summary text |
   | **EC reference** | See §2.3 → `records.ec_ref` |

5. **Raw persistence:** each row is `JSON.stringify(row)` and inserted into `source_records_raw`; the new id becomes `raw_source_row_id` for this upsert.

6. **Canonical upsert:** `upsertCanonicalRecord` (see §3).

7. **Donation detail:** `upsertDonationDetail` → `donation_details`.

8. **Entity links:** `linkEntity` for person (and org if applicable).

### 2.3 EC reference extraction (`ec_ref`)

**Code:** `lib/db/src/ingestion/ecRef.ts`

- **`normalizeEcRef`:** trim; empty → `null`.
- **`extractEcRefFromEcCsvRow(normalizedRow)`:**  
  - Tries fixed key names: `ecref`, `ecrefno`, `ec_reference`, `ecreferencenumber`, `electoralcommissionreference`, `ecreference`, `donationreference`, `donationref`, `referencenumber`.  
  - Then any key whose normalized name **contains** `ecref`.

**Important:** If the live EC CSV uses a **different** column name that does not match the above, **`ec_ref` will be null** for that row even though the commission shows a reference elsewhere. In that case we cannot dedupe by ref until we extend `extractEcRefFromEcCsvRow`.

### 2.4 In-run dedupe (same import run)

- **`seenDonationKeys`:** composite string including `ecRef`, names, amount, dates, type — skips processing **duplicate lines in the same response** after the first.

---

## 3. How `upsertCanonicalRecord` decides “same row” (EC)

**Code:** `lib/db/src/ingestion/pipeline.ts`

Order of checks:

1. **`(source_id, raw_source_row_id)`**  
   If this pair already exists (re-processing the **same** raw row id), **update** that record.

2. **`(source_id, ec_ref)`** with non-empty `ec_ref`  
   `lower(trim(records.ec_ref)) = lower(trim(incoming ref))` → **update** that record (same donation, new raw row from a later run).

3. **Fallback** (older rows never had `ec_ref` populated):  
   Scan up to **N** donation rows for this `(source_id, ec_ref is null)` ordered by `id`, parse `raw_data` with the **same** `extractEcRefFromEcCsvRow` logic; if the extracted ref matches the incoming ref → **update** that row and set `ec_ref`.

4. Otherwise → **insert** a new `records` row.

**Why it felt “hard”:**  
Re-imports **always create new `source_records_raw` rows**, so step 1 alone does **not** stop duplicates. Steps 2–3 are what tie the same EC donation across runs.

---

## 4. How we compare rows for “duplicate detection” (reports)

**Verification / admin “duplicate records”** (`lib/db/src/queries/verification.ts`):

- Groups by: `record_type`, `title`, `amount`, `source_id`, **`ec_ref`** (including `NULL` as its own bucket).
- So two rows with the **same** ref and same title/amount/source → duplicate group.  
- Two rows with **different** refs → **not** grouped as duplicates.

**Operational “possible duplicates”** (`lib/db/src/queries/operational.ts`): same grouping idea for dashboards.

---

## 5. Scripts: backfill and dedupe

| Script | Command | What it does |
|--------|---------|----------------|
| Backfill `ec_ref` from raw JSON | `pnpm --filter @workspace/scripts run backfill:ec-ref` | For EC sources, reads `source_records_raw.raw_data`, extracts ref, writes `records.ec_ref` where it was null. |
| Dedupe | `pnpm --filter @workspace/scripts run dedupe:ec-ref` | (1) SQL groups on `records.ec_ref`. (2) Parses raw JSON like ingest and groups by `(source_id, ec_ref)`; keeps lowest `id`, deletes others. `DRY_RUN=1` only prints. |

**If you only see “No duplicate …”** on an **old** checkout:

- Pull latest `scripts/src/dedupe-ec-refs.ts` (it prints diagnostics and `[column]` / `[raw]` sections).
- Run **`backfill:ec-ref`** first, then **`dedupe:ec-ref`** again.

---

## 6. Validation: what “good” looks like

| Check | Condition | If failed |
|--------|----------------|-------------|
| EC donation has ref | `ec_ref` not null or extractable from raw | Cannot reliably dedupe across runs; extend `extractEcRefFromEcCsvRow` or fix CSV. |
| No duplicate ref | Same `(source_id, lower(trim(ec_ref)))` appears once | Run dedupe script after backfill. |
| Raw exists | `raw_source_row_id` set | Provenance broken for that row. |
| Linked recipient | `person_id` set for MP donations | Orphan / linking issue. |

**Admin UI:** `AdminRecordEdit` can set **`ec_ref`**, **`admin_flagged`**, and review fields for manual QA.

---

## 7. Other importers (not EC)

These are **separate** pipelines (different `source_type`, tables, and matching rules):

| Importer | Path | Typical `records` / links |
|----------|------|---------------------------|
| RMFI | `scripts/src/importers/rmfi.ts` | Interests, etc. |
| Parliament members | `.../parliament-members.ts` | People |
| APPG | `.../appg-register.ts` | APPG records |
| Local councils | `.../local-councils.ts` | Councils |
| Local members | `.../local-members.ts` | Memberships |
| Local planning | `.../local-planning*.ts` | Planning |

See also `docs/INGESTION.md` and `docs/FULL_IMPORT_RUNBOOK.md` for orchestration.

---

## 8. Summary

1. **Raw** is always stored; **canonical** `records` + **detail** tables power the UI.  
2. **EC deduplication across runs** depends on **`ec_ref`** (column) or the **same value extracted from raw** (fallback in `upsertCanonicalRecord`).  
3. **Reports** treat “duplicate” as same **type + title + amount + source + `ec_ref`**.  
4. **Operational hygiene:** `backfill:ec-ref` → `dedupe:ec-ref` → re-import with latest code.  
5. **Incomplete / broken** rows: use **`admin_flagged`**, **`review_status` / `review_note`**, and verification/orphan reports.
