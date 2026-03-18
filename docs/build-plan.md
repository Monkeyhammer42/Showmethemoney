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

## Phase 5: Community Features (Future)

- [ ] User authentication
- [ ] Community corrections and dispute workflow
- [ ] Public API for researchers
