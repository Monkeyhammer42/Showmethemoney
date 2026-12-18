# UK Political Interests Tracker

Shows published UK public records about politicians and organisations in one place: donations, declared interests, roles and committee memberships, and company directorships. Every item links to its original source. A link between two entries means a public record connects them; it does not suggest cause or wrongdoing.

- What's built and what's open: [`docs/MVP_STATUS.md`](docs/MVP_STATUS.md)
- How to host it: [`docs/HOSTING.md`](docs/HOSTING.md). Free option (Render + Neon + GitHub Actions), your own server ([`docs/HOSTING_VPS.md`](docs/HOSTING_VPS.md)), or paid Render.

## Run it on your computer

You need **Node.js 22.12 or later**, **pnpm** (`npm install -g pnpm`) and **PostgreSQL 16** (e.g. Postgres.app on Mac, or `docker run -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:16`).

```bash
pnpm install
cp .env.example .env          # then edit .env: DATABASE_URL, ADMIN_API_KEY (and Companies House key if you have one)
pnpm db:push                  # creates the tables
pnpm seed                     # optional: fictional sample data
pnpm dev:api                  # terminal 1 – API on http://localhost:3001
pnpm dev:web                  # terminal 2 – website on http://localhost:5173
```

Load real data (each can be run on its own):

```bash
pnpm --filter @workspace/scripts import:parliament-members
pnpm --filter @workspace/scripts import:parliament-roles
pnpm --filter @workspace/scripts import:ec
pnpm --filter @workspace/scripts import:rmfi
pnpm --filter @workspace/scripts import:companies-house     # needs COMPANIES_HOUSE_API_KEY
# or everything in order:
FULL_IMPORT_SKIP=local-councils,local-members,local-planning-api pnpm --filter @workspace/scripts import:full
```

Admin pages: http://localhost:5173/admin/login (use your `ADMIN_API_KEY`). Review possible duplicates and Companies House name matches under **Verification & cleanup**.

## Checks

```bash
pnpm run typecheck
pnpm test:importers                     # parser tests, no database
TEST_DATABASE_URL=... pnpm test:bootstrap && pnpm test
pnpm run build:prod && pnpm start       # production mode on one port
```

## Layout

| Folder | What |
|---|---|
| `artifacts/web` | Website (React + Vite) |
| `artifacts/api-server` | API (Express); in production it also serves the website |
| `lib/db` | Database tables (Drizzle), queries, import pipeline |
| `lib/api-spec` | OpenAPI spec; `pnpm --filter @workspace/api-spec codegen` regenerates `lib/api-zod` and `lib/api-client-react` |
| `scripts` | Importers and maintenance scripts |
| `local-tracker` | Older separate prototype, not used by the app |

## Rules this project follows
- Neutral wording only ("linked to", "associated with", "occurred on"). No scores or rankings.
- Verified links (matched by an official identifier) are shown separately from inferred ones (name match only).
- Records are never merged because names match. Possible duplicates go to a review queue.
- API keys live in `.env` or the host's settings, never in git.
