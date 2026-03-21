# QA: Copy Audit & Test Plan

Plan for auditing all user-facing copy after Sections 1–3 implementation, plus test data setup and QA scenarios.

---

## 1. Copy Audit Checklist

### Home (`/`)
| Location | Current copy | Notes |
|----------|--------------|-------|
| Hero search placeholder | "Search for an MP, company, or APPG..." | OK; could add "or council" |
| Start here → Explore your MP | "Search for an MP by name or constituency, then explore their donations and connections." | OK |
| Start here → See top donor networks | "Filter donations by amount and see who gives to whom." | Add: "Use party, sector, date filters." |
| Start here → Follow a sample influence path | "Find connections between people and organisations through donations and interests." | Add: "Filter by date range for historical snapshots." |
| Explore the Database | "Filter by donation sizes, review status, and directness of relationships." | Add: "sector, date range" |
| Journalist card | "Open a filter-heavy workspace designed for deeper pattern-spotting across donations, interests and travel." | Add: "Copy link to share your filter set." |
| Graph Explorer card | "Find multi-step evidence-backed paths between people, organisations, and APPGs." | Add: "Export graph JSON, filter by date." |

### Search (`/search`)
| Location | Current copy | Notes |
|----------|--------------|-------|
| PageIntro title | "Search Results" | OK |
| PageIntro description | `Showing results for "${query}"` or "Enter a search term..." | OK |
| Filter labels | "Filter by:", "All parties", "All chambers", "All sectors" | OK |
| Empty state (no query) | "Use the search bar in the header to find political entities." | Add: "Use party, sector, chamber filters to narrow results." |
| Advanced filters badge | "Advanced filters" | OK |

### Graph Explorer (`/graph-explorer`)
| Location | Current copy | Notes |
|----------|--------------|-------|
| Subtitle | "Explore connections between people, organisations, and APPGs. Each link is backed by a canonical record." | Add: "Filter by date range for historical snapshots." |
| Date range label | "Date range" | OK |
| Date presets | "All dates", "Before 2020", "2020–2024" | OK |
| Copy link button | "Copy link" | OK |
| Export button | "Export graph JSON" | OK |

### Journalist Mode (`/journalist`)
| Location | Current copy | Notes |
|----------|--------------|-------|
| Copy link button | "Copy link" (in filters sidebar) | OK |
| PageIntro | "A workspace for structured digging. Combine record-type filters with descriptive presets..." | OK |

### Compare (`/compare`)
| Location | Current copy | Notes |
|----------|--------------|-------|
| Copy link | Already present | OK |

### My Investigations (`/my-investigations`)
| Location | Current copy | Notes |
|----------|--------------|-------|
| PageIntro description | "Saved entities, queries, and paths. Stored in your browser — no account required." | OK |
| Empty state | "Save an entity, compare view, or query from their pages to return to them later." | OK |

### My Watchlist (`/my-watchlist`)
| Location | Current copy | Notes |
|----------|--------------|-------|
| PageIntro description | "Entities you've added to your watchlist. Stored in your browser." | Align with My Investigations: add "— no account required" |
| Empty state | "Add people or organisations to your watchlist from their profiles to quickly access them here." | OK |

### Person / Organisation profiles
| Location | Current copy | Notes |
|----------|--------------|-------|
| Your notes (AnnotationsSection) | "Private notes stored in your browser. Not shared or verified." | OK |
| Your notes empty | "No notes yet. Add one above." | OK |
| Watchlist button | "Watch" / "Watching" | OK |

### Methodology (`/methodology`)
| Location | Current copy | Notes |
|----------|--------------|-------|
| Data Gaps section | Labels documented | OK |
| Data Sources, Matching, Limitations | Present | OK |

### Header / AppShell
| Location | Current copy | Notes |
|----------|--------------|-------|
| Nav: My investigations | OK |
| Nav: My watchlist | OK |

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

## 4. Copy Updates to Apply

Recommended changes (implementation in next step):

1. **Home** – Update Journalist and Graph cards to mention new features
2. **Home** – Update "Explore the Database" to mention sector, date range
3. **Search** – Update empty-state description to mention advanced filters
4. **Graph Explorer** – Add one line to subtitle about date filtering
5. **My Watchlist** – Add "— no account required" to align with My Investigations

---

## 5. Files to Modify (Summary)

| File | Change |
|------|--------|
| `artifacts/web/src/pages/Home.tsx` | Update card copy for Journalist, Graph, Explore Database |
| `artifacts/web/src/pages/Search.tsx` | Update empty-state copy |
| `artifacts/web/src/pages/GraphExplorer.tsx` | Extend subtitle re date range |
| `artifacts/web/src/pages/MyWatchlist.tsx` | Add "— no account required" |
| `scripts/src/seed.ts` | Add `sector` to orgs; add pre-2020 donation dates |
