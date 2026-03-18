# UK Local Political Influence Tracker

Next.js (App Router), TypeScript, Tailwind, Prisma, Postgres.

## Setup

```bash
cd local-tracker
pnpm install   # or npm install
cp .env.example .env
# Edit .env: set DATABASE_URL to your Postgres connection string
pnpm db:generate
pnpm db:push
pnpm db:seed
```

## Run

```bash
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

## Scripts

- `pnpm dev` — Next.js dev server
- `pnpm build` / `pnpm start` — Production
- `pnpm db:generate` — Generate Prisma client
- `pnpm db:push` — Push schema to DB (no migrations)
- `pnpm db:seed` — Seed demo data (Canterbury)
- `pnpm db:studio` — Prisma Studio
- `pnpm ingest` — Run council scrapers (stub)

## Project plan

See `docs/LOCAL_INFLUENCE_TRACKER_PLAN.md` and `docs/LOCAL_TRACKER_TODO.md`.
