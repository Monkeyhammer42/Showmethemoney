# Architecture

## Overview

The UK Political Influence Tracker is a full-stack web application built as a pnpm monorepo.

## Stack

- **Frontend**: React + Vite + TypeScript + Tailwind CSS
- **Backend**: Express 5 + TypeScript
- **Database**: PostgreSQL + Drizzle ORM
- **API Contract**: OpenAPI 3.1 with Orval codegen
- **Package Manager**: pnpm workspaces

## Monorepo Structure

```
├── artifacts/
│   ├── api-server/        # Express API server
│   └── web/               # React + Vite frontend
├── lib/
│   ├── api-spec/          # OpenAPI spec + codegen config
│   ├── api-client-react/  # Generated React Query hooks
│   ├── api-zod/           # Generated Zod schemas
│   └── db/                # Drizzle ORM schema + queries
├── scripts/               # Utility scripts (seed, etc.)
└── docs/                  # Project documentation
```

## Database Architecture

### Three-Layer Transparency Model

**Layer 1 — Raw Source**
- `sources` — Metadata about data sources (URL, type, review status)
- `source_documents` — Files associated with sources
- `source_records_raw` — Raw data rows before normalisation

**Layer 2 — Canonical Records**
- `records` — Standardised records with type, date, amount, review status
- `donation_details` — Donation-specific fields
- `interest_details` — Financial interest-specific fields
- `travel_details` — Sponsored travel-specific fields
- `appg_officer_details` — APPG officer appointment details
- `appg_support_details` — APPG financial support details

**Layer 3 — Derived Relationships**
- `relationships` — Connections between entities with directness and confidence

### Entity Tables
- `people` — Politicians and other individuals
- `organisations` — Companies, charities, lobby groups
- `appgs` — All-Party Parliamentary Groups

### Key Constraints
- Every record must link to a source (`source_id` FK)
- Every relationship must link to a source and two entities
- Review status, directness, and confidence band are enforced via PostgreSQL enums

## API Layer

The Express API server serves routes under `/api`:
- `GET /api/autocomplete?q=` — Autocomplete suggestions
- `GET /api/search?q=` — Global search
- `GET /api/records` — Paginated records index with filters
- `GET /api/records/:id` — Record detail
- `GET /api/sources/:id` — Source detail
- `GET /api/people/:slug` — Person profile

## Query Layer

All database queries live in `lib/db/src/queries/`. Each query returns a UI-friendly typed object, keeping business logic out of React components and API route handlers.
