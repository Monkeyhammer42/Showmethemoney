# UK Political Influence Tracker

## Overview

A public-interest civic transparency web app for exploring UK political influence using verifiable public records. Built as a pnpm workspace monorepo.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **Frontend**: React + Vite + Tailwind CSS + wouter (routing)
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle for API server), Vite (frontend)

## Structure

```text
├── artifacts/
│   ├── api-server/        # Express API server (serves /api)
│   └── web/               # React + Vite frontend (serves /)
├── lib/
│   ├── api-spec/          # OpenAPI 3.1 spec + Orval codegen config
│   ├── api-client-react/  # Generated React Query hooks
│   ├── api-zod/           # Generated Zod schemas from OpenAPI
│   └── db/                # Drizzle ORM schema, queries, DB connection
├── scripts/               # Utility scripts (seed, etc.)
├── docs/                  # Project documentation
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── tsconfig.json
└── package.json
```

## Database Architecture

Three-layer transparency model:

1. **Raw Source Layer**: `sources`, `source_documents`, `source_records_raw`
2. **Canonical Record Layer**: `records`, `donation_details`, `interest_details`, `travel_details`, `appg_officer_details`, `appg_support_details`
3. **Derived Relationship Layer**: `relationships`

Entity tables: `people`, `organisations`, `appgs`

Key enums: `review_status`, `record_type`, `entity_type`, `directness`, `confidence_band`, `relation_type`, `source_type`, `ingestion_status`, `watchlist_check_frequency`

Ingestion tables: `source_watchlist`, `ingestion_runs`, `ingestion_run_items`

## API Routes

All served under `/api`:

- `GET /api/healthz` — Health check
- `GET /api/autocomplete?q=` — Autocomplete suggestions
- `GET /api/search?q=` — Global search
- `GET /api/records` — Paginated records index (filters: recordType, reviewStatus, directness)
- `GET /api/records/:id` — Record detail
- `GET /api/sources/:id` — Source detail
- `GET /api/people/:slug` — Person profile
- `GET /api/admin/ingest/watchlist` — List source watchlist entries
- `GET /api/admin/ingest/runs` — Paginated ingestion runs
- `GET /api/admin/ingest/runs/:id` — Ingestion run detail with items
- `POST /api/admin/ingest/trigger` — Trigger an ingestion run

## Frontend Routes

- `/` — Homepage
- `/search` — Search page
- `/person/:slug` — Person profile
- `/records` — Records index
- `/records/:id` — Record detail
- `/sources/:id` — Source detail
- `/methodology` — Methodology explanation
- `/corrections` — Corrections process

## Query Layer

All DB queries in `lib/db/src/queries/`:
- `globalSearch` / `getAutocompleteSuggestions` — search across people, organisations, APPGs
- `getPersonProfilePageData` — person with records timeline
- `getSourcePageData` — source with linked records and entities
- `getRecordPageData` — record with details, source, linked entities
- `getRecordsIndex` — paginated, filterable records list
- `getWatchlistEntries` / `getWatchlistEntry` — source watchlist CRUD
- `getIngestionRuns` / `getIngestionRunDetail` — ingestion run tracking
- `createIngestionRun` / `updateIngestionRunStatus` / `createIngestionRunItem` — run lifecycle
- `updateWatchlistLastChecked` — watchlist status updates

## Pipeline Module

`scripts/src/pipeline.ts` — shared ingestion helpers:
- `fetchAndStoreRaw` — store raw source rows
- `upsertCanonicalRecord` — create canonical records
- `insertDonationDetail` / `insertInterestDetail` / `insertTravelDetail` / `insertAppgOfficerDetail` / `insertAppgSupportDetail` — detail tables
- `findOrCreatePerson` / `findOrCreateOrganisation` / `findOrCreateAppg` — entity upserts
- `getOrCreateSource` — source upserts (dedup by URL)
- `linkEntity` — attach entities to records

## Key Commands

- `pnpm run typecheck` — Full typecheck
- `pnpm --filter @workspace/api-spec run codegen` — Regenerate API client from OpenAPI
- `pnpm --filter @workspace/db run push` — Push DB schema changes
- `pnpm --filter @workspace/scripts run seed` — Seed database with sample data
- `pnpm --filter @workspace/scripts run import:ec` — Import Electoral Commission data
- `pnpm --filter @workspace/scripts run import:rmfi` — Import Register of Members' Financial Interests
- `pnpm --filter @workspace/scripts run import:appg` — Import APPG Register
- `pnpm --filter @workspace/scripts run scout` — Online scout for new sources
- `pnpm --filter @workspace/api-server run dev` — Run API server
- `pnpm --filter @workspace/web run dev` — Run frontend

## Design Principles

1. Evidence first — every claim links to a source
2. Neutral language — no implication of wrongdoing
3. Source traceability — full chain from display to source document
4. Direct vs inferred links always visually distinct
5. Auditability over cleverness
6. Small, typed components — no business logic in React
