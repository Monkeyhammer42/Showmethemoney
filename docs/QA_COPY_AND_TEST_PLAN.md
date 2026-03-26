# QA: Copy Audit & Test Plan

Copy has been updated across the site. Use this doc for QA flow and test data setup.

---

## 1. Copy Reference (Current)

### Home (`/`)
| Location | Copy |
|----------|------|
| Hero | "Trace donations, interests, and sponsored travel to their source. Every link leads to verifiable public records." |
| Search placeholder | "Search by name, constituency, or organisation..." |
| Start here | "Three ways to explore the data." |
| Cards | Find your MP; Dig into donor networks; Trace influence paths |

### Search (`/search`)
| Location | Copy |
|----------|------|
| Title | "Search" |
| No query | "What are you looking for?" / "Type a name, constituency, or organisation in the search bar above." |
| Narrow by | Party, sector, chamber |
| No matches | "Nothing found for \"{query}\". Try different terms or relax the filters." |

### Graph Explorer (`/graph-explorer`)
| Location | Copy |
|----------|------|
| Subtitle | "Map connections between people, organisations, and APPGs. Every link points to a verifiable record. Filter by date for historical snapshots." |
| Quick start | Explore one person's network; Find path between two entities; Shared intermediaries |
| No graph | "Pick an entity and click Explore..." or "Pick two entities and click Find path..." |
| Copy link / Export JSON | Present |

### Journalist Mode (`/journalist`)
| Location | Copy |
|----------|------|
| Title | "Research workspace" |
| Description | "Filter donations, interests, and travel by amount, sector, date, and more. Save queries, share links. All data from verifiable public records." |
| Share link | In filters sidebar |

### Compare, My Investigations, My Watchlist, Records, Profiles
| Page | Key copy |
|------|----------|
| Compare | "Side-by-side totals and shared connections." |
| My investigations | "Your saved entities, compare views, and filter sets. Stored locally — no account needed." |
| My watchlist | "Quick access to people and organisations you're tracking. Stored locally — no account needed." |
| Records | "Browse donations, interests, and travel. Each record links to a verifiable source." |
| Your notes | "Private to you. Stored in your browser only. Not shared or verified." |

---

## 2. Test Data Setup

### Current gap
- **Organisations**: `sector` column exists but is not set in seed. Search sector filter will return no results unless sector is populated.

### Seed changes required
1. Add `sector` to `ensureOrg` calls for demo organisations:
   - `whitfield-industrial-holdings` → sector: "Property"
   - `north-wiltshire-charitable-trust` → sector: "Healthcare" (charity)
   - `centurion-policy-forum` → sector: "Finance"
   - `summit-travel-hospitality` → sector: "Property"
   - `clarity-digital-advocacy` → sector: "Technology"
   - FC orgs: `fc-org-central` → "Finance", `fc-org-donor-a` → "Energy", `fc-org-donor-b` → "Defence", etc.

2. Ensure people span parties: Labour, Conservative, Liberal Democrat, Green Party (already present).

3. Ensure records have varied dates for historical snapshot testing:
   - Some donations pre-2020 (e.g. 2019)
   - Some 2020–2024
   - Some 2024/2025

### Commands to run
```bash
# Apply DB schema (if not already)
pnpm --filter @workspace/db push

# Run seed (creates/updates test data)
pnpm --filter @workspace/scripts seed
```

### Post-seed verification
- [ ] Search "Whitfield" → shows person
- [ ] Search with sector="Property" → shows `whitfield-industrial-holdings`, `summit-travel-hospitality`
- [ ] Search with party="Labour" → shows Marcus Chen
- [ ] Graph Explorer date preset "Before 2020" returns fewer edges if seed has pre-2020 data

---

## 3. QA Scenarios (Manual Flow)

### A. Search & advanced filters
1. Go to `/search?q=eleanor`
2. Verify results for Eleanor Whitfield
3. Set Party = "Conservative" → results should include Eleanor
4. Set Sector = "Property" (with q broad enough to hit orgs) → verify orgs with sector Property appear
5. Set Chamber = "House of Commons" → people only

### B. Graph Explorer
1. Go to `/graph-explorer`
2. Pick "Rt Hon Eleanor Whitfield MP" (or similar), Explore
3. Verify graph loads
4. Set Date range = "Before 2020" → fewer/no links if no pre-2020 data
5. Click "Copy link" → paste in new tab → same state loads
6. Click "Export graph JSON" → JSON file downloads with nodes/edges

### C. Path finding
1. Graph Explorer → Find path
2. From: person (e.g. eleanor-whitfield), To: organisation (e.g. whitfield-industrial-holdings)
3. Verify path displays
4. Set Date range, Copy link, re-open → date filter applied

### D. Journalist Mode
1. Go to `/journalist?recordType=donation&amountMin=10000`
2. Verify filtered records
3. Click "Copy link" in sidebar → paste in new tab → same filters

### E. Compare
1. Go to `/compare?left=person:1&right=person:2`
2. Click Compare
3. Click "Copy link" → shareable URL works

### F. User features (localStorage)
1. **Annotations**: Person profile → Your notes → Add note → Edit → Delete
2. **Watchlist**: Person profile → Watch → verify "Watching"; go to My Watchlist → entity listed → Remove
3. **Saved Investigations**: Person profile → Save to investigations → My Investigations → Load

### G. Public API (curl/Postman)
```
GET /api/public/people?q=eleanor
GET /api/public/people/eleanor-whitfield
GET /api/public/organisations?q=whitfield
GET /api/public/organisations/whitfield-industrial-holdings
GET /api/public/graph/path?from=person:1&to=organisation:5&maxDepth=5
```

---

## 4. Import assessment (uncategorised / failed rows)

After a full import, run:

`pnpm --filter @workspace/scripts import:assessment`

This writes JSONL under `scripts/.cache/import-uncategorised/` (gitignored), including:

- **RMFI** — `source_records_raw` rows for `register_of_interests` with no linked `records` row (plus per-row classification / skip reason).
- **Electoral Commission** — failed `ingestion_run_items` with error message and raw CSV row.
- **APPG hints** — RMFI raw rows whose JSON text mentions APPG / all-party (heuristic for manual review vs the APPG importer).

Local importers also write assessment files when relevant:

- `local-members-unmatched-council.jsonl` — CSV rows with no matched council.
- `local-planning-unmapped-sample.jsonl` — sample planning-application entities when **zero** applications map to councils (org-entity wiring issue).

Env: `IMPORT_ASSESSMENT_MAX_LINES`, `IMPORT_ASSESSMENT_APPG_HINT_LIMIT`, `LOCAL_PLANNING_UNMAPPED_SAMPLE_CAP`.

---

## 5. Files Modified (Copy)

- `Home.tsx`, `Search.tsx`, `GraphExplorer.tsx`, `JournalistMode.tsx`, `CompareEntities.tsx`
- `MyInvestigations.tsx`, `MyWatchlist.tsx`, `RecordsIndex.tsx`, `RecordDetail.tsx`
- `PersonProfile.tsx`, `OrganisationProfile.tsx`, `AppgProfile.tsx`, `SourceDetail.tsx`, `QueryBuilder.tsx`
- `AnnotationsSection.tsx`, `AnnotationCard.tsx`, `ExplainDataPanel.tsx`
- `HeaderSearch.tsx`, `SaveInvestigationButton.tsx`, `WatchlistButton.tsx`

---

## 6. Database schema sync (environments)

Schema changes live in [`lib/db`](lib/db) (Drizzle). This repo uses **`drizzle-kit push`** rather than checked-in SQL migrations. After pulling changes that add tables or columns (for example `issue_reports`, `record_duplicate_pair_dismissals`, `admin_flagged`, `disclosure_note`, etc.), apply the schema to each database:

```bash
pnpm --filter @workspace/db push
```

Use a role with DDL permissions. Run the same command (or your hosting provider’s equivalent) in staging and production when deploying code that depends on new columns or tables.
