# Build Plan

## Phase 1: Vertical Slice (Current)

The first phase delivers an end-to-end working slice: person → record → source.

### Completed

- [x] Database schema (all entity, source, record, detail, and relationship tables)
- [x] Seed data (fictional person, organisation, donation record, source)
- [x] Query layer (search, person profile, record detail, source detail, records index)
- [x] API routes (autocomplete, search, records, sources, people)
- [x] Frontend pages (home, search, person profile, record detail, source detail, records index, methodology, corrections)
- [x] Shared UI components
- [x] Layout components
- [x] Route helpers and formatters
- [x] Project documentation

### Pages Implemented

| Route | Description |
|-------|-------------|
| `/` | Homepage with search CTA |
| `/search` | Search across people, organisations, APPGs |
| `/person/:slug` | Person profile with records timeline |
| `/records` | Filterable records index |
| `/records/:id` | Record detail with source link |
| `/sources/:id` | Source detail with linked records |
| `/methodology` | Explanation of 3-layer model |
| `/corrections` | Review and correction process |

## Phase 2: Expanded Data (Future)

- [ ] Organisation detail pages
- [ ] APPG detail pages
- [ ] Interest and travel record types with real data
- [ ] Multiple data sources
- [ ] Bulk import from Electoral Commission CSV files

## Phase 3: Network Graph (Future)

- [ ] Graph nodes and edges tables
- [ ] Network visualisation (D3.js or similar)
- [ ] Path-finding between entities
- [ ] Cluster detection

## Phase 4: Scraping & Automation (In progress)

- [x] Admin trigger runs Electoral Commission ingest in-process (see `docs/INGESTION.md`)
- [ ] Wire RMFI / APPG (or file-upload path) into the same executor
- [ ] Change detection and alerts
- [ ] Scheduled import pipelines

## National + local + Companies House

See **[NATIONAL_LOCAL_MASTER_PLAN.md](./NATIONAL_LOCAL_MASTER_PLAN.md)** for the full spec.

**Done so far:**

- [x] **P0** — Schema: `councils`, `wards`, `council_memberships`, `committees`, `committee_memberships`, `planning_applications`, CH tables (`ch_import_runs`, `ch_company_cache`, `ch_officers`, `ch_psc_individuals`, `ch_person_matches`), `person_link_suggestions`; extended `record_type`, `relation_type`, `records` FKs (`council_id`, `planning_application_id`, `committee_id`).
- [x] **P1** — `lib/db` queries: `listCouncils`, `getCouncilDetailForApi`, planning helpers.
- [x] **P2 (partial)** — API: `GET /api/local/councils`, `/api/local/councils/:slug`, `/api/local/councils/:slug/planning`, `/api/local/planning/:id`.
- [x] **Seed** — `SEED_PROFILE=local-demo` adds Riversdale council, members, planning apps, CH cache stub (run after `pnpm --filter @workspace/db push`).

**UX (graph, trees, aesthetics):** see **[UX_INFLUENCE_VISUALIZATION_PLAN.md](./UX_INFLUENCE_VISUALIZATION_PLAN.md)**.

**Copy list (local + UX patches):** **[FILES_TO_COPY_LOCAL_AND_UX.md](./FILES_TO_COPY_LOCAL_AND_UX.md)**.

## Phase 5: Community Features (Future)

- [ ] User authentication
- [ ] Community corrections and dispute workflow
- [ ] Public API for researchers
