# Full Import Runbook

Use this when you want to import as much live data as possible and validate linking/import reliability.

## 1) Prep

```bash
pnpm --filter @workspace/db push
```

Optional bootstrap seed (watchlist + demo refs):

```bash
pnpm --filter @workspace/scripts seed
```

## 2) Run full import (resumable)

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

State/checkpoint file:

- `scripts/.cache/full-import-state.json`

If a required step fails, fix the issue and rerun `import:full`; completed steps are skipped automatically.

## 3) Useful controls

Run only selected steps:

```bash
FULL_IMPORT_ONLY=parliament-members,rmfi pnpm --filter @workspace/scripts import:full
```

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
PARLIAMENT_MAX_BATCHES=1000 pnpm --filter @workspace/scripts import:parliament-members
```

## 4) Post-import validation

```bash
pnpm --filter @workspace/scripts import:report
pnpm --filter @workspace/scripts import:assessment
```

`import:report` prints headline counts:

- people / people with `parliament_member_id`
- organisations / appgs
- records by type (donation, interest, travel, appg officer/support)
- linked-record counts (person/org/appg)

`import:assessment` writes JSONL under `scripts/.cache/import-uncategorised/` (RMFI rows with no linked record, EC `ingestion_run_items` failures, APPG keyword hints; local importers may also write unmatched samples). See `docs/QA_COPY_AND_TEST_PLAN.md` §4.

## 5) Reprocess without redownloading (fast refactor loop)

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

