# Hosting

The app is now **one service + one Postgres database**:

- The Node server serves both the website and the `/api` (built with `pnpm run build:prod`, started with `pnpm start`).
- The `Dockerfile` packages it, so it runs on any host that runs containers.
- The database is ordinary PostgreSQL 16. Any managed Postgres works.
- Imports run on a schedule (`pnpm --filter @workspace/scripts import:full`): on GitHub Actions, the server's cron or a Render cron job, depending on the option.

## Three ways to host it

| | Option 1: Free | Option 2: Own small server | Option 3: Render paid |
|---|---|---|---|
| Cost* | £0 | about £4–6/month | about $27/month |
| Website | Render free plan (sleeps when idle) | your server, always on | Render, always on |
| Database | Neon free (about 0.5 GB) | on your server | Render Postgres |
| Weekly data refresh | GitHub Actions (free) | server's cron | Render cron job |
| Upkeep | none | some (updates, check backups) | none |
| Files | `render.yaml`, `.github/workflows/weekly-import.yml` | `deploy/vps/`, [`docs/HOSTING_VPS.md`](HOSTING_VPS.md) | `render.paid.yaml` |

\*Prices and free-plan limits change. Check each provider's pricing page before you sign up.

**Suggested path:** start with Option 1. Move to Option 2 when the site has real visitors or the donations data outgrows the free database. The code is the same; only where it runs changes. To move data, see "Moving between hosts" below.

---

## Option 1: Free (Render + Neon + GitHub Actions)

The free Render site **goes to sleep** after about 15 minutes without visitors. The next visitor waits up to a minute while it wakes up. The free Neon database holds about **0.5 GB**, so set `EC_FROM_DATE` (step 4) to import only recent donations.

### Step 1: Put the code on GitHub
Upload this code to your repo (`Monkeyhammer42/Showmethemoney`), for example with GitHub Desktop: commit, then push.

### Step 2: Create the free database (Neon)
1. Sign up at **neon.tech** (you can use your GitHub account).
2. Create a project: any name, region **Europe (London or Frankfurt)**, Postgres **16**.
3. On the project dashboard, click **Connect**. Turn **off** "Connection pooling", then copy the connection string. It looks like
   `postgresql://user:password@ep-something.eu-west-2.aws.neon.tech/neondb?sslmode=require`
   This string is a password. Keep it private and never paste it into the code.

### Step 3: Get a Companies House key (optional, free)
developer.company-information.service.gov.uk → *Your applications* → *Create an application* → **REST** key.

### Step 4: Give GitHub the secrets for the weekly import
GitHub → your repo → **Settings → Secrets and variables → Actions**.
- **Secrets** tab → *New repository secret*:
  - `DATABASE_URL` = the Neon connection string from step 2
  - `COMPANIES_HOUSE_API_KEY` = your key from step 3 (skip it if you don't have one)
- **Variables** tab → *New repository variable*:
  - `EC_FROM_DATE` = `2019-01-01` (only donations accepted from that date on). Remove it later, once you have a bigger database, to load the full history.

### Step 5: Fill the database (first import)
GitHub → **Actions** tab → **Weekly data import** → **Run workflow**. This creates the tables and loads the data. Expect anything from 30 minutes to a few hours. A green tick means it worked. After that it runs by itself every Monday at about 3am.

### Step 6: Put the website on Render (free)
1. Sign up at **render.com** with GitHub.
2. **New → Blueprint** → choose the repo. Render reads `render.yaml` (the free version).
3. When asked for `DATABASE_URL`, paste the same Neon connection string.
4. Click **Apply** and wait for the first build (about 5–10 minutes). Your site appears at `https://uk-political-tracker.onrender.com` (or similar).
5. Admin password: Render dashboard → the service → **Environment** → copy `ADMIN_API_KEY`. Sign in at `/admin/login`.

### Step 7: Check the data
- `/admin/verification`: possible duplicates, and Companies House name matches to confirm or reject.
- `/admin/review`: rows you check become "Reviewed by a person". Everything else shows as "From official register — not individually reviewed". Disputed rows are hidden.

### When the free database fills up
Neon shows storage used on its dashboard. When it's nearly full, either upgrade the Neon plan (just change the plan; nothing else changes) or move to Option 2.

### Custom domain
Render → service → *Settings → Custom domains*. HTTPS is automatic.

---

## Option 2: Your own small server
See **[`docs/HOSTING_VPS.md`](HOSTING_VPS.md)**. Everything (website, database, HTTPS, weekly import, daily backups) runs on one rented server from `deploy/vps/`.

---

## Option 3: Everything on Render (paid, no upkeep)
Rename `render.paid.yaml` to `render.yaml` (replacing the free one), push, then in Render choose **New → Blueprint**. It creates the website, a managed database and a weekly import job. Paste your Companies House key when asked, then click **Trigger run** on the cron job once for the first data load.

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
| `EC_FROM_DATE` | optional | only import donations accepted on or after this date, e.g. `2019-01-01` (keeps small databases small) |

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

## Moving between hosts (or off Replit)
To keep reviews and manual edits when you move (Replit → Neon, or Neon → your own server), copy the whole database:
```
pg_dump "<old DATABASE_URL>" --no-owner > backup.sql
psql "<new DATABASE_URL>" < backup.sql
pnpm db:push
```
(For the server in Option 2, see "Moving from Option 1" in `docs/HOSTING_VPS.md`.)
Otherwise start fresh and run `import:full`. Re-importing is recommended because earlier imports merged people and organisations by name. Records loaded that way may have wrongly combined different donors.
