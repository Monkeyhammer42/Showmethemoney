# Influence Platform Feature Gap Analysis & Implementation Plan

Full implementation guide for Sections 1 (Implemented), 2 (Priority Gaps), and 3 (Secondary Gaps). Written in full so nothing is forgotten during implementation.

---

# Section 1: Fully Implemented (No Work Needed)

These features are already present in the codebase. Do not duplicate or change them unless upgrading.

## 1.1 Entity System (Spec #1)

**Status:** Fully implemented.

**What exists:**
- **Person** — `lib/db/src/schema/people.ts`: id, name, slug, party, chamber, constituency
- **Organisation** — `lib/db/src/schema/organisations.ts`: id, name, slug, orgType, companiesHouseId
- **APPG** — `lib/db/src/schema/appgs.ts`: id, name, slug, purpose, category
- **Council, Ward, Committee, PlanningApplication** — `lib/db/src/schema/local-government.ts`
- **Record** (disclosure events) — donations, interests, travel, APPG officer/support, etc.
- **Source** — documents from Electoral Commission, Register of Interests, etc.

**Canonical profiles:**
- Each entity has a unique `slug` used for URLs and deduplication.
- Seed script uses `ensurePerson`, `ensureOrg` to create canonical entities.
- Admin verification: `artifacts/api-server/src/routes/admin-verification.ts` — `mergePeople`, `mergeOrganisations`, `deleteDuplicateRecords`, `deleteOrphanRecord`.
- `person_link_suggestions` for MP ↔ councillor linking.
- `ch_person_matches` links Companies House officers/PSCs to people/organisations.

**Do not add:** Duplicate entity types. Role is embedded in records (officer_role, committee membership). Event is represented by records.

---

## 1.2 Relationship Graph (Spec #2)

**Status:** Fully implemented.

**What exists:**
- **GraphExplorer** — `artifacts/web/src/pages/GraphExplorer.tsx`
  - Two modes: "Explore network" (ego graph) and "Find path" (Entity A → Entity B)
  - Nodes: Person, Organisation, APPG (coloured by type)
  - Edges from records: donations, interests, travel, officer/director, APPG support, lobbied
- **ConnectionGraph** — `artifacts/web/src/components/ConnectionGraph.tsx`: force-directed layout, click-through to profiles, hover hide/pin
- Edges link to records; sheet shows evidence (record, source)
- **Relationship types** — `lib/db/src/schema/enums.ts`: `donated_to`, `received_donation_from`, `has_interest_in`, `officer_of`, `director_of`, `psc_of`, `supports_appg`, `sponsored_travel_for`, `lobbied_by`, `associated_with`

---

## 1.3 Entity Profiles (Spec #3)

**Status:** Fully implemented.

**Person Profile** — `artifacts/web/src/pages/PersonProfile.tsx`:
- Header: name, subtitle (party/chamber/constituency/local roles), stats
- Connections: InfluenceTree (financial links to orgs), "Explore their network"
- Local government: councils, committees when linked
- Context: totals (donations/interests/travel), top donors, biggest donations
- Analysis: PatternsPanel, TimelineAnalyticsV2, filters (record type, time window)
- Records: chronological list (TimelineList)

**Organisation Profile** — `artifacts/web/src/pages/OrganisationProfile.tsx`:
- Connections: InfluenceTree (donations to people), "Explore their network"
- Planning applications (linked councils)
- Absence signals (orgs missing from peer sets)
- Context: totals, top recipients
- Analysis: PatternsPanel, TimelineAnalyticsV2
- Records: chronological list

**APPG Profile** — `artifacts/web/src/pages/AppgProfile.tsx`: purpose, category, associated organisations

---

## 1.4 Timeline View (Spec #4)

**Status:** Fully implemented.

**What exists:**
- Chronological record list on Person/Organisation profiles via `TimelineList` (shared.tsx)
- Filters: record type (all/donation/interest/travel/other), time window (all/12m/3y)
- **TimelineAnalyticsV2** — `artifacts/web/src/components/TimelineAnalyticsV2.tsx`: role-switching buckets, temporal gaps, filing behaviour, lag between ingest and disclosure
- API: `GET /api/timeline/combined` (entityType, entityId, recordTypes, timeWindow)
- **PatternsPanel** highlights same-day clusters, busiest 30-day windows

---

## 1.5 Cross-Dataset Linking (Spec #5)

**Status:** Fully implemented.

**What exists:**
- Records link: `personId`, `organisationId`, `appgId`, `councilId`, `planningApplicationId`, `committeeId`
- Planning applications → `organisationId` (developer)
- Council memberships → `personId`, `councilId`, `wardId`
- Committee memberships → `personId`, `committeeId`
- Companies House: `ch_officers`, `ch_psc_individuals`, `ch_person_matches` → people/orgs
- InfluenceTree scopes: Westminster, local council, Companies House

---

## 1.6 Influence Paths (Spec #6)

**Status:** Fully implemented.

**What exists:**
- Path finding — `lib/db/src/queries/graph.ts`: BFS from A to B, configurable max depth
- API: `GET /api/graph/path?from=person:1&to=organisation:5&maxDepth=5`
- Path shown as stepper (A → B → C → …) with links to profiles in GraphExplorer
- Shared intermediaries — `getSharedIntermediaries`: orgs connecting two people via donations/interests
- API: `GET /api/analytics/shared-intermediaries?from=...&to=...`

---

## 1.7 Query & Filtering — Existing Partial Implementation (Spec #7)

**Status:** Partially implemented. Do not remove; extend with new filters (see Section 2.2).

**What exists:**
- **Search** — `/search`, `GET /api/search?q=...`: people, organisations, APPGs, councils; type filter
- **Records Index** — `/records`: record type, review status, directness; pagination
- **Journalist Mode** — `/journalist`: record type, review status, directness, entity focus; presets (high donations £10k+, interests+donations, travel)
- **Query Builder** — `/query-builder`: record type, review status, directness, entity focus; narrative builder, export JSON

---

## 1.8 Pattern Detection (Spec #8)

**Status:** Fully implemented.

**What exists:**
- **PatternsPanel** — `artifacts/web/src/components/PatternsPanel.tsx`: same-day clusters, busiest 30-day windows, evidence bands (High/Medium/Low), links to sample records
- **Analytics APIs** — `artifacts/api-server/src/routes/analytics.ts`: same-day, burst-activity, edge-volatility, role-switching, temporal-gaps, filing-behaviour
- **Absence signals** — `GET /api/patterns/org/:id`: org missing from comparable peer sets

---

## 1.9 Contextual Layer (Spec #10)

**Status:** Fully implemented.

**What exists:**
- Committee memberships: councils, committees, roles
- Government roles: chamber, constituency on Person
- APPGs: officers, support, associated organisations
- Local government: councils, wards, committees, planning applications

---

## 1.10 Local Government (Spec #11)

**Status:** Fully implemented.

**Routes:**
- `/local` — LocalHome
- `/local/councils` — LocalCouncils
- `/local/council/:slug` — LocalCouncilProfile (wards, members, committees, planning)
- `/local/council/:slug/planning` — LocalCouncilPlanning
- `/local/planning` — PlanningIndex
- `/local/planning/:id` — LocalPlanningDetail
- `/local/who-represents-me` — WhoRepresentsMe (postcode → ward, councillors)

**Data:** Councils, wards, committees, council memberships, committee memberships, planning applications, PostcodeLookup

---

## 1.11 Source & Evidence (Spec #13)

**Status:** Fully implemented.

**What exists:**
- **SourceLink** component: links to source documents
- **ExplainDataPanel** — `artifacts/web/src/components/ExplainDataPanel.tsx`: source list, provenance chain, extraction vs raw snippet
- **Record lineage** — `GET /api/records/:id/lineage`
- **Raw snippet** — `GET /api/records/:id/raw-snippet`
- **Review status**: human_checked, auto_ingested, unreviewed, disputed, corrected
- **Directness**: direct vs inferred (with badge)
- **Confidence band**: low, medium, high

---

## 1.12 Language & Safety (Spec #14)

**Status:** Implemented via neutral language throughout. No changes needed.

---

## 1.13 Comparison Mode (Spec #18)

**Status:** Fully implemented.

**What exists:**
- **CompareEntities** — `artifacts/web/src/pages/CompareEntities.tsx`
- Input: `person:123`, `organisation:456`, `appg:789`
- Output: totals, shared organisations, evidence bands, donation counts
- Export: JSON, CSV via `GET /api/export/compare`

---

## 1.14 Relationship Strength (Spec #22)

**Status:** Fully implemented.

**What exists:**
- **InfluenceTree** — `edgeStrength` prop; visual width by amount/frequency
- Evidence bands (High/Medium/Low) on records
- Volatility labels (single vs recurring) on donor links

---

## 1.15 Confidence Indicators (Spec #27)

**Status:** Fully implemented.

**What exists:**
- `confidenceBand` on records
- Evidence bands in PatternsPanel, CompareEntities, InfluenceTree
- ReviewStatusBadge, Directness badge

---

## 1.16 Relationship Categories (Spec #28)

**Status:** Implemented via `relation_type` enum. Types map to Financial (donations), Professional (officer, director, interest), Political (APPG, lobbied), Structural (shared director). No explicit category labels needed — relation labels suffice.

---

# Section 2: Priority Gaps (Your Selected Focus)

Implementation details for each gap in full.

---

## 2.1 Data Gaps & Transparency (Spec #9)

### Current State
- `formatMoney` in `artifacts/web/src/lib/format.ts` returns "Amount not specified" when amount is null
- No explicit labels for: "Below reporting threshold", "Value not disclosed", "Not publicly available", "Spousal interests not disclosed"

### Implementation Plan

#### Step 1: Define gap labels
Add to `artifacts/web/src/lib/format.ts` (or new `artifacts/web/src/lib/dataGaps.ts`):

```
Gap labels:
- "Amount not specified" (existing — when amount is null and no reason)
- "Value not disclosed" (when source explicitly withholds)
- "Below reporting threshold" (record exists, amount below EC threshold)
- "Not publicly available" (known gap, no data)
- "Spousal interests not disclosed" (for interests where applicable)
```

#### Step 2: Schema option (choose one)
**Option A — No schema change:** Use only `amount: null` and infer from context. Add `disclosureNote` or `gapReason` as optional text column on `donation_details` or `records` if we need to store the reason.

**Option B — Add enum:** Add `disclosure_status` to records or donation_details: `disclosed` | `not_disclosed` | `below_threshold` | `not_available` | `spousal_not_disclosed`. Default `disclosed` when amount present.

Recommendation: Start with Option A. Add a `disclosureNote` text column to records if we ingest data that explicitly states the reason. Otherwise, use "Amount not specified" for all null amounts and document in Methodology that we don't distinguish below-threshold from not-disclosed unless the source states it.

#### Step 3: Display logic
- In `RecordDetail`, `TimelineList`, `PersonProfile`, `OrganisationProfile`: when displaying amount, if `amount` is null:
  - If `disclosureNote` or `disclosure_status` exists, show the matching label
  - Else show "Amount not specified"
- Add a small info tooltip or Methodology link explaining what each label means

#### Step 4: Files to modify
- `artifacts/web/src/lib/format.ts` — add `getDataGapLabel(record)` or `formatDisclosureStatus(record)`
- `artifacts/web/src/pages/RecordDetail.tsx` — use new formatter for amount display
- Shared `TimelineList` / record card components — use new formatter
- `artifacts/web/src/pages/Methodology.tsx` — add "Data gaps" subsection explaining labels

#### Step 5: Seed / ingest
If we add `disclosureNote` or `disclosure_status`, update ingestion to populate when source data provides it (e.g. EC "Below threshold" field).

---

## 2.2 Query & Filtering Extensions (Spec #7)

### Current State
- Records API: `recordType`, `reviewStatus`, `directness` only
- No amount range, date range, sector, or organisation filter
- Journalist Mode: client-side "high donations" preset only

### Implementation Plan

#### Filter 1: Donation amount (min/max)

**Backend:**
- File: `lib/db/src/queries/records.ts`
- Add to `getRecordsIndex` opts: `amountMin?: number`, `amountMax?: number`
- Logic: For donation records, join `donation_details` and filter on `amount` (numeric). For interest/travel, optionally use `extractAmountFromText` — but that's expensive at query time. Simpler: only apply amount filter when `recordType === "donation"` and filter on `records.amount` or donation_details.amount.
- Ensure we handle records where amount is stored in `records.amount` (check schema).

**API:**
- File: `artifacts/api-server/src/routes/records.ts` (or wherever records index is served)
- Add query params: `amountMin`, `amountMax` (optional numbers)
- Pass to `getRecordsIndex`

**Frontend:**
- `artifacts/web/src/pages/JournalistMode.tsx`: Add amount range inputs (min £, max £). Replace or supplement client-side "high donations" preset.
- `artifacts/web/src/pages/QueryBuilder.tsx`: Add amount filter controls.
- `artifacts/web/src/pages/RecordsIndex.tsx`: Add amount filter if applicable.

#### Filter 2: Date range

**Backend:**
- File: `lib/db/src/queries/records.ts`
- Add to `getRecordsIndex` opts: `dateFrom?: string` (ISO date), `dateTo?: string` (ISO date)
- Add `and(gte(records.date, dateFrom), lte(records.date, dateTo))` when provided
- Handle null dates: decide whether to include or exclude (recommend: exclude from range filter if date is null)

**API:**
- Add query params: `dateFrom`, `dateTo`

**Frontend:**
- JournalistMode, QueryBuilder, RecordsIndex: Add date pickers or preset ranges (e.g. last 12 months, 2020–2023)

#### Filter 3: Sector (organisation)

**Schema:**
- File: `lib/db/src/schema/organisations.ts`
- Add column: `sector: text("sector")` — nullable. Values: "Energy", "Finance", "Defence", "Property", "Healthcare", "Other" (or enum)
- Migration: `pnpm --filter @workspace/db push` or generate migration

**Seed:**
- In `scripts/src/seed.ts`, when creating organisations, optionally set sector. Could derive from Companies House SIC codes if available, or leave null for now.

**Backend:**
- When filtering records by sector: need to filter records where `records.organisationId` points to an org with `sector = X`. So:
  - Add to `getRecordsIndex` opts: `sector?: string`
  - Join organisations, add `eq(organisations.sector, sector)` when sector provided
  - Only applies to records that have organisationId

**API:**
- Add query param: `sector`

**Frontend:**
- Search page: Add sector filter when viewing org results
- Query Builder / Journalist Mode: Add sector dropdown
- Records Index: Add sector filter

**Sector taxonomy decision:** Use fixed enum for simplicity. Possible values: Energy, Finance, Defence, Property, Healthcare, Technology, Media, Other. Add `sector` enum or text to schema.

#### Files to modify (summary)
- `lib/db/src/queries/records.ts` — amountMin, amountMax, dateFrom, dateTo, sector
- `lib/db/src/schema/organisations.ts` — sector column
- `artifacts/api-server/src/routes/records.ts` — pass new params
- `artifacts/api-server/src/routes/operational.ts` or `query/execute` — if Query Builder uses different endpoint, add params there too
- `artifacts/web/src/pages/JournalistMode.tsx` — amount, date, sector UI
- `artifacts/web/src/pages/QueryBuilder.tsx` — same
- `artifacts/web/src/pages/RecordsIndex.tsx` — same
- `scripts/src/seed.ts` — set sector for seeded orgs where possible

---

## 2.3 Methodology Hub Expansion (Spec #31)

### Current State
- `artifacts/web/src/pages/Methodology.tsx`: 3-layer model, direct vs inferred, review statuses
- Missing: data sources list, how matching works, limitations, update frequency

### Implementation Plan

#### Section to add: Data Sources
- List each source with:
  - Name (e.g. Electoral Commission, Register of Members' Financial Interests)
  - URL to official source
  - What we ingest (donations, interests, etc.)
  - Update frequency (e.g. "Updated by EC weekly"; "Parliament updates monthly")
- Pull from config or hardcode. If we have `sources` table with metadata, could query; else static content.

#### Section to add: How Matching Works
- Entity resolution: how we map raw donor names to canonical Person/Organisation
- Merge process: admin verification, merge people/orgs
- Inferred links: how we derive Person A → Person B via shared org
- Confidence bands: how we assign High/Medium/Low

#### Section to add: Limitations
- Coverage gaps: what we don't have (e.g. spousal interests, some registers)
- Update lag: delay between source publication and our ingest
- Data quality: auto-ingested vs human-checked
- Known issues: link to corrections page

#### Section to add: Update Frequency
- When each source is refreshed
- If ingestion is scheduled, mention schedule (e.g. nightly)
- If manual, say "on demand" or "periodically"

#### Files to modify
- `artifacts/web/src/pages/Methodology.tsx` — add four new SectionHeading blocks with content
- Optional: create `artifacts/web/src/data/methodology.ts` with structured data (sources, frequencies) to avoid hardcoding in JSX

---

## 2.4 Guided Exploration (Spec #32, #34)

### Current State
- Homepage: search CTA, "How the Tracker Works" cards
- No "Start Here" or onboarding
- No Simple/Advanced mode toggle

### Implementation Plan

#### "Start Here" section
- **Location:** Either expand `artifacts/web/src/pages/Home.tsx` or create `/explore` route
- **Content (three entry points):**
  1. **"Explore your MP"** — Link to search or who-represents-me. Could add postcode input that redirects to person profile if we can resolve postcode → MP.
  2. **"See top donor networks"** — Link to Journalist Mode with high-donations preset, or to Compare with a pre-selected pair
  3. **"Follow a sample influence path"** — Link to GraphExplorer with pre-filled from/to (e.g. person:1 → organisation:5) or a static example path

- **UI:** Card grid similar to "How the Tracker Works", with clear CTAs

#### Simple vs Advanced mode (Spec #34)
- **Simple mode:** Fewer filters, basic connections, cleaner UI
- **Advanced mode:** Full graph, all filters, Query Builder, etc.
- **Implementation options:**
  - **A:** URL param `?mode=simple` or `?mode=advanced` — read in layout, apply different nav or page variants
  - **B:** User preference in localStorage `influence_mode: "simple" | "advanced"` — toggle in header/footer
- **Where it applies:** GraphExplorer (simple = fewer node types, less controls), Search (simple = basic filters only), Journalist/Query Builder (simple = hide or collapse)
- **Default:** Simple for new users

#### Files to modify
- `artifacts/web/src/pages/Home.tsx` — add "Start Here" section
- Optional: `artifacts/web/src/pages/Explore.tsx` — if we want dedicated explore page
- `artifacts/web/src/App.tsx` — add route for /explore if created
- `artifacts/web/src/components/layout/AppShell.tsx` — add mode toggle (or in footer)
- `artifacts/web/src/lib/userPreferences.ts` — localStorage read/write for mode
- `artifacts/web/src/pages/GraphExplorer.tsx` — respect mode, hide advanced controls in simple
- `artifacts/web/src/pages/Search.tsx` — possibly simplify filters in simple mode

---

## 2.5 Trending / Notable Activity (Spec #33)

### Current State
- Homepage has no dynamic "trending" content
- No API for recent large donations or new connections

### Implementation Plan

#### API
- Create `lib/db/src/queries/trending.ts`
  - `getTrendingDonations(opts: { days?: number; minAmount?: number; limit?: number })`
    - Query records where recordType=donation, date within last N days, amount >= minAmount
    - Order by amount desc or date desc
    - Return: record id, title, amount, date, person, organisation, source
  - Optionally: `getTrendingConnections(opts)` — recently created records that form new person-org links (harder to define "new")
- Create `artifacts/api-server/src/routes/trending.ts`
  - `GET /api/trending/donations?days=30&minAmount=10000&limit=10`
  - `GET /api/trending` — combined endpoint returning donations + optionally connections
- Register route in `artifacts/api-server/src/routes/index.ts`

#### Homepage
- Add section "Notable recent activity" or "Recent large donations"
- Fetch from `/api/trending`
- Display as card grid: amount, date, donor → recipient, link to record
- **Copy:** Neutral, descriptive. "Recent donation of £X from Y to Z" — no sensational language.

#### Threshold
- Configurable: e.g. £10,000 for "large". Store in env or constant `TRENDING_MIN_AMOUNT = 10000`

#### Files to create/modify
- `lib/db/src/queries/trending.ts` — new
- `artifacts/api-server/src/routes/trending.ts` — new
- `artifacts/api-server/src/routes/index.ts` — use trendingRouter
- `artifacts/web/src/pages/Home.tsx` — fetch and display trending section

---

## 2.6 National Government Contracts (Spec #3, #5)

### Current State
- Planning applications (local council) exist
- No national government contracts (e.g. Contracts Finder)

### Implementation Plan

#### Schema
- Create `lib/db/src/schema/government-contracts.ts`:
  - `id`, `title`, `value` (numeric or text for "not disclosed"), `organisationId` (FK), `awardingBody`, `awardDate`, `sourceId`, `sourceUrl`, `createdAt`, `updatedAt`
  - Add to schema index and migrations
- Add `record_type` for `government_contract` if we want contracts as records, or keep as separate table. Simpler: separate `government_contracts` table linked to organisations.

#### Data source
- UK Contracts Finder: https://www.find-tender.service.gov.uk/ — API or bulk download
- May require registration for API key
- Ingest script: `scripts/src/importers/contracts-finder.ts` (or similar)
  - Fetch contracts, match organisation by name to our organisations table
  - Insert into government_contracts
  - Handle duplicates (same contract ref)

#### Organisation profile
- In `artifacts/web/src/pages/OrganisationProfile.tsx`:
  - Add "Government contracts" section when org has linked contracts
  - Query: `getContractsByOrganisation(organisationId)`
  - Display: title, value, awarding body, date, link to source

#### Graph / relationships
- Optionally add government_contract as node/edge type in graph
- Or just show on org profile for now

#### Files to create/modify
- `lib/db/src/schema/government-contracts.ts` — new
- `lib/db/src/schema/index.ts` — export
- `lib/db/src/queries/government-contracts.ts` — getContractsByOrganisation, listContracts
- `scripts/src/importers/contracts-finder.ts` — new (or stub)
- `artifacts/api-server/src/routes/organisations.ts` or new route — API for contracts by org
- `artifacts/web/src/pages/OrganisationProfile.tsx` — Government contracts section
- `artifacts/api-server/src/routes/index.ts` — register if new route

---

## 2.7 Saved Investigations (Spec #16) — localStorage

### Current State
- No saved investigations

### Implementation Plan

#### localStorage schema
```ts
// Key: "influence_saved_investigations"
// Value: JSON array
[
  {
    id: string,           // uuid
    name: string,          // user label
    type: "entity" | "query" | "path",
    payload: {
      // entity: { entityType, slug }
      // query: { recordType, amountMin, ... }
      // path: { from: "person:1", to: "org:5" }
    },
    notes?: string,
    createdAt: string     // ISO
  }
]
```

#### Library
- Create `artifacts/web/src/lib/savedInvestigations.ts`:
  - `getSavedInvestigations(): SavedInvestigation[]`
  - `saveInvestigation(inv): void`
  - `deleteInvestigation(id): void`
  - `updateInvestigation(id, updates): void`
  - All read/write localStorage

#### UI: Save button
- **Person profile:** "Save to investigations" — saves type=entity, payload={ entityType: "person", slug }
- **Organisation profile:** Same
- **Compare page:** Save current left/right — type=query or a special type "compare", payload={ left, right }
- **Graph path result:** Save from/to — type=path, payload={ from, to }
- **Query Builder:** Save current filters — type=query, payload={ recordType, amountMin, ... }

#### UI: My Investigations page
- Route: `/my-investigations`
- List all saved items
- Each row: name, type, "Load" (navigates to relevant page with payload applied), "Edit" (rename, notes), "Delete"
- "Load" behaviour:
  - entity → navigate to /person/:slug or /organisation/:slug
  - query → navigate to /journalist or /query-builder with params
  - path → navigate to /graph-explorer with from/to
  - compare → navigate to /compare with left/right

#### Files to create/modify
- `artifacts/web/src/lib/savedInvestigations.ts` — new
- `artifacts/web/src/pages/MyInvestigations.tsx` — new
- `artifacts/web/src/App.tsx` — add route /my-investigations
- `artifacts/web/src/components/layout/AppShell.tsx` — add nav link
- PersonProfile, OrganisationProfile, CompareEntities, GraphExplorer, QueryBuilder — add "Save" button
- Create shared `SaveInvestigationButton` component that opens modal for name/notes, then saves

---

# Section 3: Secondary Gaps (Lower Priority)

Full implementation details for when these are tackled.

---

## 3.1 "Why am I seeing this?" Per-Connection Explanations (Spec #21)

### What's wanted
Every surfaced connection or pattern includes an explanation: "This connection exists because Person A is director of Company B; Company B donated to Person C."

### Implementation
- **ConnectionGraph:** On edge hover or click, show tooltip/popover with explanation text
- **Explanation generation:** For each edge, we have the underlying records. Build text: "A → B via [record type]: [record title]. Source: [source name]." For inferred paths, add: "Inferred: A is director of Org X; Org X donated to B."
- **API:** Either compute client-side from edge data, or add `explanation` field to graph API response per edge
- **Files:** ConnectionGraph.tsx, graph API response type, possibly new `buildEdgeExplanation(edge)` in lib

---

## 3.2 Network Centrality Metrics (Spec #12)

### What's wanted
Highlight "highly connected individuals", "central organisations", "frequently recurring intermediaries".

### Implementation
- **Backend:** Add `lib/db/src/queries/network.ts`:
  - `getCentralPeople(limit)`: people with most connections (degree = count of distinct orgs + people linked)
  - `getCentralOrganisations(limit)`: orgs with most connections
  - Query: count edges per entity, order by count desc
- **API:** `GET /api/analytics/central-entities?type=person|organisation&limit=10`
- **UI:** "Highly connected" badge on Person/Organisation profile when they rank in top N
- **Alternative:** Add `connectionCount` to person/org API response, compute on demand
- **Files:** New query, analytics route, PersonProfile, OrganisationProfile

---

## 3.3 Geographic Mapping (Spec #20)

### What's wanted
Map donations by region, company locations, MP constituencies. Show regional clusters.

### Implementation
- **Data:** Need geographic data: constituency boundaries, postcode → region, org addresses
- **Options:** GeoJSON for constituencies, postcode lookup (we have who-represents-me)
- **Tech:** Leaflet or Mapbox for map; cluster donations by recipient constituency
- **Pages:** New /map route or section on homepage
- **Effort:** High — requires geo data source and map integration

---

## 3.4 Historical Snapshots (Spec #23)

### What's wanted
"Show network as of 2020", "Before/after election".

### Implementation
- **Challenge:** Current schema is point-in-time. We'd need either:
  - Temporal tables (effective_from, effective_to) for records/relationships
  - Or snapshot tables populated periodically
- **Simpler approach:** Filter records by date: "Show only records before 2020" — gives a partial historical view but not full graph state
- **Full approach:** Event sourcing or bi-temporal schema — significant refactor

---

## 3.5 Bulk Exploration Mode (Spec #24)

### What's wanted
Explore groups: "All MPs in a party", "All donors above £X", "All companies in a sector".

### Implementation
- **Party filter:** Add to search/query: filter people by `party`
- **Donors above £X:** Already possible with amount filter; add "group by donor" view
- **Companies in sector:** Sector filter (from 2.2) + "View all in sector" page
- **UI:** New page or enhanced search: select group (e.g. "Conservative MPs"), show as list with aggregate stats, link to compare or graph
- **Files:** Search API (add party filter), new or extended queries, new GroupExplorer or similar page

---

## 3.6 Export & Shareable Links (Spec #25)

### Current
- Compare: JSON/CSV export
- Query Builder: copy JSON

### Add
- **Shareable URLs:** Encode state in query params:
  - `/compare?left=person:1&right=person:2`
  - `/graph-explorer?mode=path&from=person:1&to=org:5`
  - `/journalist?recordType=donation&amountMin=10000`
- **"Copy link"** button on Compare, GraphExplorer, Journalist, Query Builder
- **Graph data export:** Add "Export graph as JSON" on GraphExplorer — export nodes + edges in standard format (e.g. Cytoscape, D3)

---

## 3.7 User Annotations (Spec #26)

### What's wanted
Users can annotate entities and relationships. Notes are private, clearly marked as user-generated.

### Implementation (localStorage)
- **Schema:** `{ annotations: [{ entityType, entityId, text, createdAt }] }`
- **UI:** "Add note" on Person/Org profile; notes shown in collapsible "Your notes" section
- **Must not mix with verified data:** Clear visual separation, "Your notes" heading
- **Files:** New lib (annotations.ts), PersonProfile, OrganisationProfile, AnnotationCard component

---

## 3.8 Advanced Search by Role/Sector (Spec #29)

### What's wanted
Search by role (e.g. "MPs with second jobs"), sector, donation patterns. Autocomplete entities.

### Implementation
- **Role:** Extend search to filter by chamber, constituency, committee membership
- **Sector:** Filter orgs by sector (from 2.2)
- **Donation patterns:** "Donors who gave >£X to multiple MPs" — more complex query
- **Autocomplete:** Already exists for search; ensure it includes entity type, maybe sector
- **Files:** Search API, autocomplete API, Search.tsx

---

## 3.9 Public API Expansion (Spec #30)

### Current
- `/public/councils`, `/public/councils/:slug`, `/public/records`

### Add
- `/public/people` — list/search people
- `/public/people/:slug` — person detail (read-only)
- `/public/organisations` — list/search orgs
- `/public/organisations/:slug` — org detail
- `/public/graph/path` — path finding (same as internal, but public)
- Rate limiting, optional API key for higher limits
- **Files:** `artifacts/api-server/src/routes/public.ts`, possibly new public-entities.ts

---

## 3.10 Entity Watchlists (Spec #35)

### Current
- Admin watchlist for ingestion. No user-facing watchlist.

### Implementation (localStorage)
- **Schema:** `{ watchlist: [ entityType, entityId or slug ] }`
- **UI:** "Add to watchlist" star on Person/Org profile; "My watchlist" page listing watched entities with quick links
- **Future:** When auth exists, sync to backend
- **Files:** watchlist.ts lib, PersonProfile, OrganisationProfile, MyWatchlist page

---

# Appendix: File Reference

| Area | Key Files |
|------|-----------|
| Schema | `lib/db/src/schema/*.ts` |
| Queries | `lib/db/src/queries/*.ts` |
| API routes | `artifacts/api-server/src/routes/*.ts` |
| Web routes | `artifacts/web/src/App.tsx` |
| Person profile | `artifacts/web/src/pages/PersonProfile.tsx` |
| Organisation profile | `artifacts/web/src/pages/OrganisationProfile.tsx` |
| Graph explorer | `artifacts/web/src/pages/GraphExplorer.tsx` |
| Home | `artifacts/web/src/pages/Home.tsx` |
| Methodology | `artifacts/web/src/pages/Methodology.tsx` |
| Format/display | `artifacts/web/src/lib/format.ts` |
| Seed | `scripts/src/seed.ts` |
