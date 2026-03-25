# Full Import Runbook

Use this when you want to import as much live data as possible and validate linking/import reliability.

## 0) Clean slate (optional): delete the database contents

**Postgres** — connect with your admin user and reset the schema (destructive):

```bash
# Example: replace connection string as needed
psql "$DATABASE_URL" -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
```

Then apply the Drizzle schema:

```bash
pnpm --filter @workspace/db push
```

**Resume state** — so a full import does not skip steps from an old run, either delete the checkpoint file or disable resume for the first run:

- Delete `scripts/.cache/full-import-state.json`, **or**
- Prefix the import with `FULL_IMPORT_RESUME=false` (one shot).

---

## 1) Prep

```bash
pnpm --filter @workspace/db push
```

That applies schema changes (including `records.external_id`, `records_history`, `events`, `ingestion_errors`, `entity_identities`, etc.).

**Optional — backfill RMFI `external_id` from stored raw JSON** (existing DBs after upgrade):

```bash
pnpm --filter @workspace/scripts run backfill:external-ids
```

**Importer unit tests** (APPG hash stability, etc.):

```bash
pnpm --filter @workspace/scripts run test:importers
```

Optional bootstrap seed (watchlist + demo refs):

```bash
pnpm --filter @workspace/scripts seed
```

---

## 2) “Complete” import: environment (no artificial caps)

Set these **before** `import:full` when you want maximum coverage (tune timeouts for your network).

| Variable | Suggested | Purpose |
|----------|-----------|---------|
| `PARLIAMENT_MAX_BATCHES` | `5000` or higher | Avoid truncating historical members (default `500` in the importer). |
| `PARLIAMENT_CURRENT_ONLY` | unset or `false` | Include former members where the API exposes them. |
| `EC_PAGE_SIZE` | `5000` | EC CSV page size. |
| `EC_MAX_DATE_CURSOR_SHIFTS` | `3650` or higher | Safety bound for EC date-cursor pagination. |
| `EC_FETCH_TIMEOUT_MS` | `120000` | Large EC pages may need a longer timeout. |
| `IMPORT_ASSESSMENT_MAX_LINES` | `200000` | Large gap exports after import. |
| `LOCAL_MEMBERS_CSV_URL` | *national roster URL* | See §3 — not the demo York extract. |
| `LOCAL_MEMBERS_CSV_URLS` | `url1,url2` | Merge multiple CSVs (one header row from the first file). |
| `LOCAL_MEMBERS_CSV_PATH` | path to `.csv` | Read from disk instead of HTTP (e.g. after `fetch:national-councillors`). |
| `FULL_IMPORT_INCLUDE_SPATIAL_PLANNING` | `true` | Appends **heavy** `import:local-planning` (spatial crawl) after API planning. |

**Do not** set `LOCAL_ALLOW_DEFAULT_COUNCIL=1` for a full national run (it mis-attaches rows missing a council column).

Example (bash):

```bash
export PARLIAMENT_MAX_BATCHES=5000
export PARLIAMENT_CURRENT_ONLY=false
export FULL_IMPORT_RESUME=false
# National councillors — set one of: LOCAL_MEMBERS_CSV_URL, LOCAL_MEMBERS_CSV_URLS, or LOCAL_MEMBERS_CSV_PATH
export LOCAL_MEMBERS_CSV_URL="https://example.com/your-national-councillors.csv"
# Optional: include spatial planning crawl (very slow / large)
# export FULL_IMPORT_INCLUDE_SPATIAL_PLANNING=true

pnpm --filter @workspace/scripts import:full
```

---

## 3) National councillor roster

The demo default in `import:local-members` points at a **small** ArcGIS extract. For nationwide coverage:

1. Obtain a **UK-wide councillor CSV** (column names must match what `local-members` expects — see `docs/DATA-FLOW-ALL-IMPORTERS.md`). Sources such as **Open Council Data UK** publish yearly files; use their licence terms.
2. Either pass the URL directly, merge multiple URLs, download to disk, or use the helper:

```bash
NATIONAL_COUNCILLORS_CSV_URL="https://your-csv-url/councillors.csv" \
  pnpm --filter @workspace/scripts fetch:national-councillors

LOCAL_MEMBERS_CSV_PATH=scripts/.cache/national-councillors.csv \
  pnpm --filter @workspace/scripts import:local-members
```

(`LOCAL_MEMBERS_CSV_PATH` takes precedence over URL(s) if both are set.)

---

## 4) Run full import (resumable)

```bash
pnpm --filter @workspace/scripts import:full
```

Default step order:

1. `import:parliament-members`
2. `import:rmfi`
3. `import:appg`
4. `import:ec`
5. `import:local-councils` (optional)
6. `import:local-members` (optional)
7. `import:local-planning-api` (optional)
8. **`import:local-planning`** (optional, **only** if `FULL_IMPORT_INCLUDE_SPATIAL_PLANNING=true`) — spatial planning crawl

State/checkpoint file:

- `scripts/.cache/full-import-state.json`

If a required step fails, fix the issue and rerun `import:full`; completed steps are skipped automatically.

**Manual spatial step** (if you did not set `FULL_IMPORT_INCLUDE_SPATIAL_PLANNING`):

```bash
pnpm --filter @workspace/scripts import:local-planning
```

---

## 5) Useful controls

Run only selected steps:

```bash
FULL_IMPORT_ONLY=parliament-members,rmfi pnpm --filter @workspace/scripts import:full
```

When using `FULL_IMPORT_ONLY` with spatial planning, include `local-planning-spatial` if you also set `FULL_IMPORT_INCLUDE_SPATIAL_PLANNING=true`.

Skip selected steps:

```bash
FULL_IMPORT_SKIP=local-councils,local-members,local-planning-api pnpm --filter @workspace/scripts import:full
```

Disable resume:

```bash
FULL_IMPORT_RESUME=false pnpm --filter @workspace/scripts import:full
```

Use npm instead of pnpm:

```bash
PACKAGE_MANAGER=npm pnpm --filter @workspace/scripts import:full
```

Parliament importer scope controls:

```bash
# default imports current + former members (where exposed)
PARLIAMENT_CURRENT_ONLY=true pnpm --filter @workspace/scripts import:parliament-members
PARLIAMENT_MAX_BATCHES=5000 pnpm --filter @workspace/scripts import:parliament-members
```

---

## 6) Post-import validation

**Full DB integrity + coverage** (duplicates, orphans, external ids, ingestion errors):

```bash
pnpm run validate:data
```

Optional: `VALIDATE_STRICT=1` also fails on duplicate people/org *groups* (merge candidates). `VALIDATE_JSON=1` prints one JSON summary line.

**Headline counts + last ingestion runs:**

```bash
pnpm --filter @workspace/scripts import:report
```

**Export uncategorised / failed / gap rows for manual QA** (JSONL):

```bash
pnpm --filter @workspace/scripts import:assessment
```

Optional: namespace one run’s files:

```bash
IMPORT_ASSESSMENT_RUN_ID=2025-03-24-full pnpm --filter @workspace/scripts import:assessment
# Writes under scripts/.cache/import-runs/2025-03-24-full/
```

`import:assessment` writes (under the chosen output directory):

- `rmfi-raw-without-record.jsonl`
- `electoral-commission-failed.jsonl`
- `rmfi-appg-keyword-hints.jsonl`
- `ingestion-errors.jsonl`
- `councils-without-memberships.jsonl`
- `mps-without-local-membership.jsonl`

Importers may also write `local-members-unmatched-council.jsonl` and `local-planning-unmapped-sample.jsonl` next to the same assessment output when applicable.

See `docs/QA_COPY_AND_TEST_PLAN.md` §4.

If `validate:data` reports missing `ec_ref`, duplicate EC refs, or missing RMFI external ids, run the backfills **then** validate again:

```bash
pnpm --filter @workspace/scripts run backfill:ec-ref
pnpm --filter @workspace/scripts run dedupe:ec-ref
pnpm --filter @workspace/scripts run backfill:external-ids
pnpm run validate:data
```

---

## 7) Reprocess without redownloading (fast refactor loop)

When you change parsing/matching logic and want to replay stored raw rows:

```bash
# Reprocess all supported sources from raw storage
pnpm --filter @workspace/scripts import:reprocess

# Reprocess EC only
pnpm --filter @workspace/scripts import:reprocess:ec

# Reprocess RMFI only
pnpm --filter @workspace/scripts import:reprocess:rmfi

# Reprocess APPG links only (parsed from RMFI raw rows)
pnpm --filter @workspace/scripts import:reprocess:appg
```

Optional controls:

```bash
# Run only selected reprocess steps
REPROCESS_ONLY=ec pnpm --filter @workspace/scripts import:reprocess

# Run selected steps in sequence
REPROCESS_ONLY=rmfi,appg pnpm --filter @workspace/scripts import:reprocess

# Replay a specific electoral_commission source id
REPROCESS_SOURCE_ID=123 pnpm --filter @workspace/scripts import:reprocess:ec

# Replay a specific register_of_interests source id
REPROCESS_SOURCE_ID=123 pnpm --filter @workspace/scripts import:reprocess:rmfi
REPROCESS_SOURCE_ID=123 pnpm --filter @workspace/scripts import:reprocess:appg

# Preview APPG provider->organisation mapping without writes
REPROCESS_DRY_RUN=1 pnpm --filter @workspace/scripts import:reprocess:appg

# Preview RMFI or EC reprocess without writes
REPROCESS_DRY_RUN=1 pnpm --filter @workspace/scripts import:reprocess:rmfi
REPROCESS_DRY_RUN=1 pnpm --filter @workspace/scripts import:reprocess:ec

# Preview all selected steps without writes
REPROCESS_DRY_RUN=1 REPROCESS_ONLY=ec,rmfi,appg pnpm --filter @workspace/scripts import:reprocess
```

---

## Limits and honesty

- External APIs may rate-limit or change shape; EC uses date-cursor fallback when pages repeat.
- Spatial planning (`import:local-planning`) can run for a **long** time and store large volumes.
- **No missed connections** is a quality goal: use `validate:data` + assessment JSONL + iterative backfills, not a single guaranteed pass.
