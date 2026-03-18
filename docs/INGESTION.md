# Ingestion (MP app)

## Admin “Run now” (API)

`POST /api/admin/ingest/trigger` with `{ "sourceWatchlistId": <id> }`:

1. Creates an `ingestion_runs` row linked to that watchlist entry.
2. Returns **202** and starts ingestion **in the API process** (background `setImmediate`).
3. **Electoral Commission** watchlist entries (`source_type = electoral_commission`) run the same logic as `pnpm import:ec`.

Refresh **Admin → Ingestion history** to see status, counts, and per-row items.

## CLI (unchanged)

- `pnpm --filter @workspace/scripts import:ec` — still works; creates its own run (no watchlist).
- RMFI / APPG importers — still CLI-only until wired in `lib/db/src/ingestion/executor.ts`.

## Shared code

- `lib/db/src/ingestion/pipeline.ts` — raw rows, records, entities (used by all importers).
- `lib/db/src/ingestion/electoralCommissionIngest.ts` — EC CSV ingest.
- `lib/db/src/ingestion/executor.ts` — dispatches by watchlist `source_type`.

## Adding a new in-process source

1. Implement `runXIngest(runId: number)` (pattern: `electoralCommissionIngest.ts`).
2. Add a `case` in `executor.ts` for that `source_type`.
3. Seed a watchlist row with matching `source_type`.

Do **not** call `pool.end()` from ingest modules used by the API.
