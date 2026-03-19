# Files to copy (local government + Graph UX)

Run a full build locally after copying:

```bash
pnpm run build
pnpm --filter @workspace/db push
# optional demo data:
SEED_PROFILE=local-demo pnpm --filter @workspace/scripts run seed
```

---

## One block — copy every path below

```
lib/db/src/schema/enums.ts
lib/db/src/schema/local-government.ts
lib/db/src/schema/companies-house.ts
lib/db/src/schema/person-links.ts
lib/db/src/schema/records.ts
lib/db/src/schema/index.ts
lib/db/src/queries/local.ts
lib/db/src/queries/index.ts
lib/db/src/queries/graph.ts
lib/db/src/ingestion/pipeline.ts
artifacts/api-server/src/routes/local.ts
artifacts/api-server/src/routes/index.ts
artifacts/api-server/src/tests/local-api.test.ts
artifacts/web/src/lib/influenceTokens.ts
artifacts/web/src/components/GraphEntityPicker.tsx
artifacts/web/src/pages/GraphExplorer.tsx
artifacts/web/src/components/InfluenceTree.tsx
scripts/src/seed.ts
docs/build-plan.md
docs/NATIONAL_LOCAL_MASTER_PLAN.md
docs/NATIONAL_LOCAL_LINKED_PLAN.md
docs/UX_INFLUENCE_VISUALIZATION_PLAN.md
docs/FILES_TO_COPY_LOCAL_AND_UX.md
```

All paths are **relative to the repo root** (same folder as `package.json`).

---

## Copy on Linux/macOS (from repo root)

Save the list (without comments) to `manifest.txt`, then:

```bash
tar czf patch-local-ux.tgz -T manifest.txt
```

Restore into another clone:

```bash
tar xzf patch-local-ux.tgz -C /path/to/other-repo
```

---

## Copy on Windows (PowerShell, from repo root)

```powershell
$files = @(
  "lib/db/src/schema/enums.ts",
  "lib/db/src/schema/local-government.ts",
  "lib/db/src/schema/companies-house.ts",
  "lib/db/src/schema/person-links.ts",
  "lib/db/src/schema/records.ts",
  "lib/db/src/schema/index.ts",
  "lib/db/src/queries/local.ts",
  "lib/db/src/queries/index.ts",
  "lib/db/src/queries/graph.ts",
  "lib/db/src/ingestion/pipeline.ts",
  "artifacts/api-server/src/routes/local.ts",
  "artifacts/api-server/src/routes/index.ts",
  "artifacts/api-server/src/tests/local-api.test.ts",
  "artifacts/web/src/lib/influenceTokens.ts",
  "artifacts/web/src/components/GraphEntityPicker.tsx",
  "artifacts/web/src/pages/GraphExplorer.tsx",
  "artifacts/web/src/components/InfluenceTree.tsx",
  "scripts/src/seed.ts",
  "docs/build-plan.md",
  "docs/NATIONAL_LOCAL_MASTER_PLAN.md",
  "docs/NATIONAL_LOCAL_LINKED_PLAN.md",
  "docs/UX_INFLUENCE_VISUALIZATION_PLAN.md",
  "docs/FILES_TO_COPY_LOCAL_AND_UX.md"
)
$dest = "C:\path\to\other-repo"   # <-- change
foreach ($f in $files) {
  $full = Join-Path $dest $f
  New-Item -ItemType File -Force -Path $full | Out-Null
  Copy-Item -Force $f $full
}
```

---

## What each group does

| Area | Files |
|------|--------|
| **DB schema** | `enums`, `local-government`, `companies-house`, `person-links`, `records`, `index` |
| **DB queries** | `local.ts`, `graph.ts`, `queries/index`, `pipeline.ts` |
| **API** | `routes/local.ts`, `routes/index.ts`, `local-api.test.ts` |
| **Web UX** | `influenceTokens`, `GraphEntityPicker`, `GraphExplorer`, `InfluenceTree` |
| **Seed** | `scripts/src/seed.ts` (incl. `local-demo` + `srcLocal` fix) |
| **Docs** | master plan, UX plan, build-plan, this manifest |
