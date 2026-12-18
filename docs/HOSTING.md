# Hosting plan (not tied to Replit)

The app is now **one service + one Postgres database**:

- The Node server serves both the website and the `/api` (built with `pnpm run build:prod`, started with `pnpm start`).
- The `Dockerfile` packages it, so it runs on any host that runs containers.
- The database is ordinary PostgreSQL 16. Any managed Postgres works.
- Imports run as a scheduled job using the same image (`pnpm --filter @workspace/scripts import:full`).

## Recommended: Render (simplest for a non-developer)

Why: one file (`render.yaml`) creates everything, the database is managed and backed up, secrets live in a dashboard, and no server needs looking after.

| Piece | What it is | Rough cost* |
|---|---|---|
| Web service (`starter`) | website + API, always on | ~$7/month |
| Postgres (`basic-1gb`) | the data | ~$20/month |
| Cron job (weekly imports) | refreshes data | a few cents per run |

\*Prices change. Check render.com/pricing before you start. A cheaper option is a smaller database plan while you test (the full donations history needs more space than the smallest plans have).

### Steps

1. Push this code to your GitHub repo (`Monkeyhammer42/Showmethemoney`).
2. Sign up at render.com with GitHub. Choose **New → Blueprint** and pick the repo. Render reads `render.yaml`.
3. When asked, paste your **Companies House API key** (get it free: https://developer.company-information.service.gov.uk/ → *Your applications* → *Create* → *REST* key). `ADMIN_API_KEY` is generated for you; copy it from the service's *Environment* tab to sign in at `/admin/login`.
4. Click **Apply**. The first deploy builds the image, creates the tables (`pnpm db:push`) and starts the site.
5. **First data load** (once): in the cron job page click **Trigger run**. The first run is long (Electoral Commission history is big), so later weekly runs are much quicker.
6. Approve data: imported rows start as *auto-ingested*. Public pages currently only show approved rows, so review them at `/admin/review`.
   ⚠️ There is also a `bulk-approve` script, but it labels every row **"Human checked"** even though nobody checked them. Don't use it until we decide how unreviewed official-register data should appear (see `docs/MVP_STATUS.md`, "Open decisions").
7. Review possible duplicates and Companies House name matches at `/admin/verification`.

### Custom domain
Render → service → *Settings → Custom domains*. HTTPS is automatic.

## Alternatives (same Dockerfile, no code changes)

| Host | Notes |
|---|---|
| **Railway** | Very similar to Render. Add a Postgres plugin and set `DATABASE_URL`, `ADMIN_API_KEY` and `COMPANIES_HOUSE_API_KEY`. Use its cron for imports. |
| **Fly.io** | Cheaper for small sites, but more command-line work (`fly launch`). Use a managed Postgres such as Neon or Supabase. |
| **A small VPS** (e.g. Hetzner, DigitalOcean) | Cheapest long-term, but you maintain the server: `docker run` + Postgres + `cron`. Only worth it if someone can look after it. |
| **Neon / Supabase** (database only) | Managed Postgres with free tiers. Good for testing; set `DATABASE_URL` to their connection string (with `sslmode=require`). |

## Settings (environment variables)

| Name | Needed | What |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string |
| `ADMIN_API_KEY` | yes | password for `/admin` (long random value) |
| `COMPANIES_HOUSE_API_KEY` | for Companies House | free key, see above |
| `PORT` | set by host | port the server listens on |
| `FULL_IMPORT_SKIP` | optional | importers to skip, e.g. `local-councils,local-members,local-planning-api` |

Locally these go in a `.env` file (copy `.env.example`). `.env` is git-ignored. **Never commit keys.** On a host, set them in the host's dashboard.

## Data: what is imported and how often

| Source | Script | Key needed | Suggested schedule |
|---|---|---|---|
| UK Parliament Members API (MPs, Lords) | `import:parliament-members` | no | weekly |
| UK Parliament Members API (roles, committees) | `import:parliament-roles` | no | weekly |
| Register of Members' Financial Interests | `import:rmfi` | no | weekly |
| APPG register | `import:appg` | no | weekly |
| Electoral Commission donations | `import:ec` | no | weekly (the register updates quarterly) |
| Companies House | `import:companies-house` | **yes** | weekly; refreshes companies older than 30 days |

`import:full` runs them in that order. The Electoral Commission import comes before Companies House because donation records supply the company numbers.

### Limits to know about
- Companies House allows 600 requests per 5 minutes. The importer waits between calls (`CH_DELAY_MS`, default 550 ms). Each company uses about 3 calls.
- The Parliament roles importer makes one call per MP or peer (around 1,500 current, more if historic members are included). It takes about 5–10 minutes.

## Backups
Managed Postgres (Render, Neon, Supabase) takes automatic daily backups. Before big changes, also take a manual export: `pg_dump "$DATABASE_URL" > backup.sql`.

## Moving data off Replit
If the Replit database holds data you want to keep (manual edits, reviews), export it before switching:
```
pg_dump "<replit DATABASE_URL>" --no-owner > replit-backup.sql
psql "<new DATABASE_URL>" < replit-backup.sql
pnpm db:push
```
Otherwise start fresh and run `import:full`. Re-importing is recommended because earlier imports merged people and organisations by name. Records loaded that way may have wrongly combined different donors.
