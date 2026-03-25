# Data flow: all importers (non-EC)

This document mirrors the structure of [DATA-FLOW-EC-AND-VALIDATION.md](./DATA-FLOW-EC-AND-VALIDATION.md): **source → parsing → tables filled → identity / dedupe → validation / failure modes**.

**Electoral Commission donations** are fully documented there; this file covers **everything else** wired through `scripts/src/importers/` and the full-import orchestrator.

---

## 1. Quick reference

| Importer | Script (`pnpm --filter @workspace/scripts run …`) | Primary tables | Canonical `records`? |
|----------|---------------------------------------------------|------------------|----------------------|
| Parliament members | `import:parliament-members` | `people` | No |
| RMFI (interests + travel) | `import:rmfi` | `source_records_raw`, `records`, `interest_details` / `travel_details`, `relationships` | Yes |
| APPG register | `import:appg` | `source_records_raw`, `records`, `appgs`, `appg_officer_details` / `appg_support_details` | Yes |
| Local councils (LPA list) | `import:local-councils` | `councils`, `source_records_raw` | No |
| Local members (CSV) | `import:local-members` | `people`, `wards`, `council_memberships`, `sources` | No |
| Planning (API / org-entity) | `import:local-planning-api` | `planning_applications`, `sources`, raw stored once | No |
| Planning (spatial) | `import:local-planning` | Same `planning_applications` (alternate council resolution) | No |

Full import order (`scripts/src/import-full.ts`): `parliament-members` → `rmfi` → `appg` → `electoral-commission` → `local-councils` → `local-members` → `local-planning-api`. (Spatial planning is a **separate** script, not in that list.)

---

## 2. Cross-cutting: `upsertCanonicalRecord` (RMFI, APPG, EC)

Code: [`lib/db/src/ingestion/pipeline.ts`](../lib/db/src/ingestion/pipeline.ts). Match order:

1. **`(source_id, external_id_type, external_id)`** — stable business key (RMFI `interest.id` as `rmfi_interest_id`; APPG `appg_entry_v1` hash; EC donations also mirror `ec_ref` as `electoral_commission_ref`).
2. **`(source_id, raw_source_row_id)`** — same-run / legacy pointer.
3. **Donations:** `(source_id, ec_ref)` plus raw-json EC ref fallback — see [DATA-FLOW-EC-AND-VALIDATION.md](./DATA-FLOW-EC-AND-VALIDATION.md).
4. Otherwise **insert** a new `records` row.

Each run still appends new `source_records_raw` rows for audit; **`raw_source_row_id` on `records` is refreshed** when an existing row is matched by external id or EC ref so provenance points at the latest raw insert.

**Related columns:** `records.last_seen_at`, `records.is_active`, `records.parse_version`, `records.parse_confidence`. **Append-only history:** `records_history` snapshots before updates. **Derived timeline:** `events` (`event_type = canonical_record`) per record. **Structured ingest failures:** `ingestion_errors`. **Per-source cursors:** `ingestion_cursors`. **Identity graph:** `entity_identities` (e.g. `people_slug`, `parliament_member_id`, `local_council_member_v1`).

**CLI (scripts):** many importers accept `--dry-run` (no writes) and `--since=<ISO>` where noted (often informational only if the upstream API has no filter).

---

## 3. Parliament members (`import:parliament-members`)

**File:** `scripts/src/importers/parliament-members.ts`

| Item | Detail |
|------|--------|
| **Source** | `https://members-api.parliament.uk/api/Members/Search` (JSON, paginated, `take=20`). |
| **Env** | `PARLIAMENT_CURRENT_ONLY` (`true` = only current members), `PARLIAMENT_MAX_BATCHES` (default 500 batches). |
| **Parsing** | Each item has `id` (Parliament member id), `nameDisplayAs` / `nameListAs`, party, house, constituency. |
| **Tables** | **`people` only** — no `records`, no raw table in this script (no `fetchAndStoreRaw`). |
| **Identity / upsert** | 1) Match `people.parliament_member_id` = API `id`. 2) Else match `people.slug` = `slugify(name)`. 3) If slug exists with **different** `parliament_member_id`, **skip**. 4) Else **insert** with slug `baseSlug-memberId` to avoid collisions. |
| **Validation / gaps** | Slug collisions across renames are handled by keeping existing slug when matched by `parliament_member_id`. |

---

## 4. RMFI — Register of Members’ Financial Interests (`import:rmfi`)

**File:** `scripts/src/importers/rmfi.ts`  
**Parsing helpers:** `scripts/src/lib/rmfi-api-parse.ts`

| Item | Detail |
|------|--------|
| **Source** | `https://interests-api.parliament.uk/api/v1/Interests` (JSON, `Skip`/`Take`, `ExpandChildInterests=true`). |
| **Raw storage** | Full API object per interest → `source_records_raw` (`raw_data` = `JSON.stringify(interest)`). |
| **Source row** | `getOrCreateSource` — `source_type` = **`register_of_interests`**. |
| **Branching** | If category is **travel** (`parseTravelFromApiInterest` / `TRAVEL_CATEGORIES`): `record_type` = **`travel`** + `travel_details` + optional `relationships` (`sponsored_travel_for`). Else: **`interest`** + `interest_details`. |
| **Entities** | `findOrCreatePerson` from member fields; optional `findOrCreateOrganisation` for travel sponsor. |
| **Fields on `records`** | Same as pipeline defaults plus **`external_id` / `external_id_type`** (`rmfi_interest_id` + Parliament `id`), **`parse_version`** (`rmfi_v1`). |
| **Dedupe** | **Primary:** `(source_id, rmfi_interest_id)`; raw row is fallback. Rows without API `id` log `ingestion_errors` and are skipped. |
| **Validation / gaps** | Contract check warns if required JSON fields (e.g. `id`) are missing. **Backfill** old rows: `pnpm --filter @workspace/scripts run backfill:external-ids`. |

---

## 5. APPG register (`import:appg`)

**File:** `scripts/src/importers/appg-register.ts`

| Item | Detail |
|------|--------|
| **Source** | Same **Interests API** as RMFI (`/api/v1/Interests`), full scan. |
| **Parsing** | `parseAppgEntriesFromInterests` — regex / category filters to extract **APPG name**, officers, support lines, dates from interest text and `fields`. |
| **Source row** | `source_type` = **`appg_register`**. |
| **Tables** | `appgs` via `findOrCreateAppg`; for each officer/support: **`source_records_raw`** (synthetic JSON), **`records`** (`appg_officer` / `appg_support`), **`appg_officer_details`** / **`appg_support_details`**, `linkEntity` to person/org/appg. |
| **Dedupe** | **`appg_entry_v1`** hash on `(appg name + officer/support fields + date)`; **`parse_version`** `appg_v1`. |
| **Validation / gaps** | If Parliament **changes wording** in categories, `parseAppgEntriesFromInterests` may return **fewer** entries; logs “No APPG entries parsed”. |

---

## 6. Local councils (`import:local-councils`)

**File:** `scripts/src/importers/local-councils.ts`

| Item | Detail |
|------|--------|
| **Source** | `https://www.planning.data.gov.uk/entity.json?dataset=local-planning-authority&limit=500` (JSON). |
| **Source row** | `source_type` = **`other`** (Planning Data LPA). |
| **Raw storage** | Each entity JSON → `source_records_raw`. |
| **Tables** | **`councils`** — `slug`, `name`, `gss_code` (from `reference`), `tier` (heuristic from name), `country` (default England). |
| **Identity / upsert** | **Lookup by `councils.slug`**. If exists → **update** name/gss/tier; else **insert**. |
| **Dedupe** | Stable **slug** from normalised name; **no** `records` table. |

---

## 7. Local members CSV (`import:local-members`)

**File:** `scripts/src/importers/local-members.ts`

| Item | Detail |
|------|--------|
| **Source** | CSV URL: `LOCAL_MEMBERS_CSV_URL` or default ArcGIS URL. |
| **Source row** | `source_type` = **`other`** (“Local Council Members CSV”). |
| **Parsing** | `parseCsv` / `normaliseRows` — flexible header names for councillor, council, GSS, ward, party, role. |
| **Tables** | **`people`** (`chamber` = `Local Council`), **`wards`**, **`council_memberships`** (with `source_id` on membership). **No** `records`. |
| **Council resolution** | `findCouncilId`: GSS code → slug/name variants → `councilNameToKey` map. Optional **`LOCAL_ALLOW_DEFAULT_COUNCIL`** + **`LOCAL_DEFAULT_COUNCIL_NAME`** (fallback council). |
| **Person identity** | **`slugify(councillorName)`** — same name → same person row updated. |
| **Membership dedupe** | **Unique** on `(person_id, council_id, role)` — same triple → skip insert (`duplicateMembership` counter). |
| **Env** | `LOCAL_MEMBERS_CLEANUP=1` purges memberships (and optionally local-only people/wards) for this source. |
| **Validation / gaps** | `unmatchedCouncil` when no council row matches; diagnostics logged. |

---

## 8. Planning applications — API / org-entity (`import:local-planning-api`)

**Script:** `import:local-planning-api` → `scripts/src/importers/local-planning.ts`

| Item | Detail |
|------|--------|
| **Source** | `planning.data.gov.uk` `dataset=planning-application` (paginated `links.next`). |
| **Source row** | `source_type` = **`other`** (“Planning Data - Planning Applications”). |
| **Raw storage** | Full page of entities stored once via `fetchAndStoreRaw`. |
| **Council mapping** | `buildOrgEntityToCouncilMap`: LPA entities’ `organisation-entity` + GSS `reference` → `councils.id`. Fallback: **`buildReferencePrefixToCouncilMap`** from **existing** `planning_applications` (prefix of reference string → council with most rows). |
| **Tables** | **`planning_applications`** only (no `records`). |
| **Identity / upsert** | **`(council_id, reference)`** — unique application id per council. **Update** title, dates, `source_url`, `source_id` if exists. |
| **Validation / gaps** | If **zero** rows map to a council, run **writes sample JSONL** to `.cache/import-uncategorised/local-planning-unmapped-sample.jsonl` and may exit early. |

---

## 9. Planning applications — spatial (`import:local-planning`)

**Script:** `import:local-planning` → `scripts/src/importers/local-planning-spatial.ts`

| Item | Detail |
|------|--------|
| **Source** | Same Planning Data API, with **geometry** fields on LPA + planning-application entities. |
| **Council resolution** | LPA **MULTIPOLYGON** parsed to rings; **point-in-polygon** for application **POINT** (from `point` / `geometry` WKT). |
| **Tables** | **`planning_applications`** — same `(council_id, reference)` upsert as API importer. |
| **Env** | `LOCAL_PLANNING_MAX_APPS`, `LOCAL_PLANNING_SCAN_CAP` limit how many apps are scanned / parsed. |
| **Validation / gaps** | Apps **without** parseable point are skipped; apps **outside** all LPA polygons are skipped. |

---

## 10. Validation and flagging (all pipelines)

| Mechanism | What it does |
|-----------|----------------|
| **`ingestion_runs` / `ingestion_run_items`** | Per-run status; row-level failures store `error_message`. |
| **`ingestion_errors`** | Structured failures (`error_type`, `severity`, optional `payload_snapshot`) for clustering and upstream-change detection. |
| **`records.review_status`** | `auto_ingested` vs `human_checked` / `disputed` / `corrected` — public site often filters on approved statuses. |
| **`records.admin_flagged`** | Manual admin follow-up (`AdminRecordEdit`). |
| **Verification report** (`lib/db/src/queries/verification.ts`) | Duplicate people/orgs, duplicate **records** (grouped by type, title, amount, source, **`ec_ref`**), orphan FKs. |
| **Scripts** | `import:assessment`, `backfill:*`, `dedupe:ec-ref`, etc. — see `docs/FULL_IMPORT_RUNBOOK.md`, `docs/INGESTION.md`. |

---

## 11. Summary table: “what is the dedupe key?”

| Pipeline | Stable key in DB |
|----------|------------------|
| Parliament members | `parliament_member_id` or `slug` |
| RMFI | **`(source_id, external_id_type, external_id)`** with `rmfi_interest_id` |
| APPG | **`(source_id, appg_entry_v1, hash)`** |
| EC donations | **`(source_id, ec_ref)`** + raw fallback; optional **`electoral_commission_ref`** on `external_id` |
| Councils | `councils.slug` |
| Local members | Person `slug`; membership `(person_id, council_id, role)` |
| Planning apps | **`(council_id, reference)`** |

---

## 12. Related docs

- [DATA-FLOW-EC-AND-VALIDATION.md](./DATA-FLOW-EC-AND-VALIDATION.md) — Electoral Commission only.
- [INGESTION.md](./INGESTION.md) — ingestion overview.
- [FULL_IMPORT_RUNBOOK.md](./FULL_IMPORT_RUNBOOK.md) — run full import, resume, env.
