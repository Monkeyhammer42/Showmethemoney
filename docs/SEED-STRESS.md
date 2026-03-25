# Stress seed profile (`SEED_PROFILE=stress`)

The stress profile loads **default** demo data, then **feature-coverage** analytics fixtures, then **local-demo** (Riversdale council, planning, councillors), then **exhaustive stress fixtures** from [`scripts/src/seed-stress-exhaustive.ts`](../scripts/src/seed-stress-exhaustive.ts).

## Commands

| Command | Purpose |
|--------|---------|
| `pnpm run seed:stress` | Run stress seed against `DATABASE_URL` (repo root). |
| `pnpm --filter @workspace/scripts run seed:stress` | Same, from workspace filter. |
| `pnpm run test:bootstrap:stress` | `drizzle-kit push` + stress seed on `TEST_DATABASE_URL`. |

Optional: `SEED_STRESS_BAD_DUPES=1` — inserts two **identical** donation rows (same `record_type`, `title`, `amount`, `source_id`, `ec_ref`) so **`pnpm run validate:data` fails** until you dedupe. Omit for a clean validation run.

## Graph: 5-hop chain (stress hop fixtures)

Edges follow [`lib/db/src/queries/graph.ts`](../lib/db/src/queries/graph.ts) `fetchOutgoingEdges` (donation / interest / travel). From `stress-hop-person-0`, walking outgoing edges with increasing depth reaches `stress-hop-org-2` in **five** steps.

```mermaid
flowchart LR
  P0["person stress-hop-person-0"]
  O0["org stress-hop-org-0"]
  P1["person stress-hop-person-1"]
  O1["org stress-hop-org-1"]
  P2["person stress-hop-person-2"]
  O2["org stress-hop-org-2"]
  P0 -->|"donation"| O0
  O0 -->|"donation"| P1
  P1 -->|"interest"| O1
  O1 -->|"donation"| P2
  P2 -->|"travel"| O2
```

**Try:** `/person/stress-hop-person-0`, `/organisation/stress-hop-org-0`, ego graph with `depth=5` if your API exposes it.

## Riversdale (local-demo) subgraph

After stress seed, Riversdale fixtures exist (same as `local-demo`):

- Council: `riversdale`
- Planning: e.g. `RV/2024/0892` (Whitfield Industrial applicant)
- Councillors: `eleanor-whitfield` (MP + councillor overlap), `ada-huxley`, `ben-okonkwo`, `clara-singh`

**Try:** `GET /api/local/councils/riversdale`, planning endpoints as in [`docs/FULL_IMPORT_RUNBOOK.md`](FULL_IMPORT_RUNBOOK.md).

## Key slugs (verify in UI)

| Slug | Role |
|------|------|
| `stress-hop-person-0` … `stress-hop-person-2` | Hop-chain MPs (5-edge path) |
| `stress-hop-org-0` … `stress-hop-org-2` | Hop-chain companies |
| `stress-appg-mp` | APPG officer/support matrix person |
| `stress-appg-matrix` | APPG slug (`/appg/stress-appg-matrix`) |
| `eleanor-whitfield` | Default MP + Riversdale councillor overlap |
| `ada-huxley`, `ben-okonkwo`, `clara-singh` | Riversdale councillors |
| `whitfield-industrial-holdings` | Contract + CH match + dual-flow donation |

**URLs:** `/person/<slug>`, `/organisation/<org-slug>`, `/appg/stress-appg-matrix`

## Record types (coverage)

Each row below is created in stress (or by layered profiles) with a distinct title where needed so **`validate:data` passes** unless `SEED_STRESS_BAD_DUPES=1`.

| record_type | Example title / note |
|-------------|----------------------|
| donation | Default + FC + hop chain + dual-flow Whitfield → hop P0 |
| interest | Default + FC + hop chain |
| travel | Default + FC + hop chain |
| appg_officer | Stress APPG matrix |
| appg_support | Stress APPG matrix |
| local_register_entry | `Stress local_register_entry` (Riversdale) |
| planning_application | `Stress planning_application record` (links `planning_application_id`) |
| committee_membership | `Stress committee_membership record` (Eleanor + planning committee) |
| ch_officer_snapshot | `Stress CH officer snapshot` + `ch_officers` + `ch_person_matches` |

## Source types (coverage)

Stress seed adds dedicated sources for: `companies_house`, `lobbying_register`, `other`, `manual_entry` (plus existing EC / register / travel / APPG from default + FC).

**Messy raw** JSON is inserted under the lobbying source (`rowIndex=9001`) for parser stress.

### Representative record_type × source_type matrix

Not every pairing exists in real pipelines; below is what this seed **materialises** (blank = no dedicated row for that pair).

|  | electoral_commission | register_of_interests | parliamentary_record | appg_register | companies_house | lobbying_register | manual_entry | other |
|--|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| donation | yes | — | — | — | — | — | — | — |
| interest | — | yes | — | — | — | — | — | — |
| travel | — | — | yes | — | — | — | — | — |
| appg_officer | — | — | — | yes | — | — | — | — |
| appg_support | — | — | — | yes | — | — | — | — |
| local_register_entry | — | — | — | — | — | — | yes | — |
| planning_application | — | — | — | — | — | — | yes | — |
| committee_membership | — | — | — | — | — | — | yes | — |
| ch_officer_snapshot | — | — | — | — | yes | — | — | — |

Feature-coverage and default layers add more EC/register/travel/APPG rows than the stress-only slice above.

## Raw source rows (`source_records_raw`) and snippets

Stress fixtures insert **ingestion-style** raw payloads with **different shapes**:

- **EC donations** (`source_id` = demo EC): compact key objects, pretty-printed JSON string, nested objects.
- **Register interest**: multi-line text in JSON values.
- **Travel**: nested keys (`_parser` metadata).
- **APPG** (`rowIndex` 9201–9202): noisy whitespace and mixed keys (same `sources` row as FC demo — indices avoid 401–404).
- **Manual** (planning / committee / local): CSV fragment string vs JSON objects.
- **Companies House**: `officers` array fragment.
- **Lobbying** (`rowIndex` 9001): mixed-case keys — **not** linked to a `records` row (orphan raw for QA).

Canonical `records` rows set `raw_source_row_id` so the API can return provenance:

- `GET /api/records/:id/raw-snippet` — truncated text for UI (`getRecordRawSnippetData` in [`lib/db/src/queries/records.ts`](../lib/db/src/queries/records.ts))
- `GET /api/records/:id/raw` — full raw blob

After seeding, hop-chain record ids are stable on a fresh DB (e.g. **60–64** for donations/interest/travel); re-run links existing rows and **backfills** `raw_source_row_id` if it was null.

## Entity links and suggestions

- **`entity_links`**: `stress-hop-org-0` ↔ `stress-hop-org-1` (`associated_with`), `source_record_id` → CH snapshot record.
- **`person_link_suggestions`**: `stress-hop-person-0` ↔ `stress-hop-person-1` (unreviewed).

## Government contracts

One row on **Whitfield Industrial Holdings** (`government_contracts`) with `award_date` and `awarding_body` for org-level “spend received” narrative alongside donations.

## Donation stats naming (ego graph)

[`fetchEntityFinancialStats`](../lib/db/src/queries/graph.ts) assigns donation amounts on **person** rows to the **`donated`** field and on **organisation** rows to **`received`** — naming is historical; see code comments when verifying UI.

## Validation

```bash
export DATABASE_URL='postgresql://...'
pnpm run validate:data
```

With default stress seed (no `SEED_STRESS_BAD_DUPES`), expect **pass** if the DB is otherwise clean. With `SEED_STRESS_BAD_DUPES=1`, expect **duplicate record groups** failure until duplicates are removed.

## Re-running seed

The stress exhaustive block is **idempotent** for stable titles: hop-chain donations/interests/travel, APPG matrix rows, local `records` rows, `government_contracts`, CH snapshot, bad-dupe pair (skipped if any bad-dupe row exists), `entity_links`, and `person_link_suggestions`. Re-running `pnpm run seed:stress` or `test:bootstrap:stress` should log `(existing)` for those fixtures instead of inserting duplicates.

**Default + feature-coverage** layers in `seed.ts` still add rows on every run where their helpers are not fully idempotent; for a perfectly clean repeat, reset the DB (`DROP SCHEMA public` + `pnpm --filter @workspace/db push`) then seed once.
