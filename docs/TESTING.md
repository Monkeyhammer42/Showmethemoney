# Automated tests (Vitest)

## Prerequisites

- Postgres **test** database URL in `TEST_DATABASE_URL` (separate from production/dev). The host must **resolve and accept connections from where you run tests** (Replit’s runner cannot reach a placeholder hostname like `...` or a URL pasted from docs — use Replit’s Postgres “connection string” or your real DB host).
- **`pnpm install` at repo root must succeed** (installs Vitest and api-server devDependencies). If you see `ERR_PNPM_CATALOG_ENTRY_NOT_FOUND_FOR_SPEC`, pull the latest `pnpm-workspace.yaml` (catalog must include entries used by `catalog:` deps).

## Order of operations (Linux / Replit / macOS)

`test:bootstrap` **requires** `TEST_DATABASE_URL` to be set in the environment **before** you run it (`set` in cmd.exe does not apply to child processes the same way; use `export` on bash).

Use your **real** connection string (from Replit Database tool / Secrets). Do **not** paste placeholder text, angle brackets, or example hostnames — a bad URL often shows `ENOTFOUND` with hostname `base` or similar.

```bash
export TEST_DATABASE_URL="postgresql://user:pass@host:5432/your_test_db"
pnpm install
pnpm test:bootstrap
export TEST_DATABASE_URL="postgresql://user:pass@host:5432/your_test_db"
pnpm test
```

**Windows (cmd):**

```bat
set TEST_DATABASE_URL=postgresql://user:pass@host:5432/your_test_db
pnpm install
pnpm test:bootstrap
set TEST_DATABASE_URL=postgresql://user:pass@host:5432/your_test_db
pnpm test
```

## One-time (or after schema changes)

Push schema and seed **feature-coverage** fixtures (only after `export TEST_DATABASE_URL=...`):

```bash
pnpm test:bootstrap
```

## Run tests

```bash
export TEST_DATABASE_URL="postgresql://..."   # same URL as bootstrap
pnpm test
```

UI smoke tests (`ExplainDataPanel`, `PatternsPanel`, `TimelineAnalyticsV2`) use mocked `fetch` and do not require the DB. If `TEST_DATABASE_URL` is unset, **analytics/graph API tests are skipped**; the smoke tests still run.

## Files to copy (sync)

- `scripts/src/testBootstrap.ts`
- `scripts/package.json` (script `test:bootstrap`)
- `artifacts/api-server/package.json`, `vitest.config.ts`, `src/test/setup.ts`
- `artifacts/api-server/src/tests/*.test.ts`, `*.test.tsx`
- Root `package.json` scripts `test`, `test:bootstrap`
- `pnpm-workspace.yaml` (catalog entries for api-server test deps)
- `docs/TESTING.md`

After pulling, run `pnpm install` (updates lockfile if `pnpm-workspace.yaml` catalog changed), then `pnpm test:bootstrap` with `TEST_DATABASE_URL` set, then `pnpm test`.
