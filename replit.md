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

Key enums: `review_status`, `record_type`, `entity_type`, `directness`, `confidence_band`, `relation_type`, `source_type`

## API Routes

All served under `/api`:

- `GET /api/healthz` — Health check
- `GET /api/autocomplete?q=` — Autocomplete suggestions
- `GET /api/search?q=` — Global search
- `GET /api/records` — Paginated records index (filters: recordType, reviewStatus, directness)
- `GET /api/records/:id` — Record detail
- `GET /api/sources/:id` — Source detail
- `GET /api/people/:slug` — Person profile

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

## Key Commands

- `pnpm run typecheck` — Full typecheck
- `pnpm --filter @workspace/api-spec run codegen` — Regenerate API client from OpenAPI
- `pnpm --filter @workspace/db run push` — Push DB schema changes
- `pnpm --filter @workspace/scripts run seed` — Seed database with sample data
- `pnpm --filter @workspace/api-server run dev` — Run API server
- `pnpm --filter @workspace/web run dev` — Run frontend

## Design Principles

1. Evidence first — every claim links to a source
2. Neutral language — no implication of wrongdoing
3. Source traceability — full chain from display to source document
4. Direct vs inferred links always visually distinct
5. Auditability over cleverness
6. Small, typed components — no business logic in React
