# UK Local Political Influence Tracker — Implementation Plan

Full-stack MVP: Next.js (App Router), TypeScript, Tailwind, Prisma, Postgres.  
Design: civic-tech, evidence-backed, neutral language, no accusations.

---

## 1. Folder structure

```
local-tracker/
├── prisma/
│   ├── schema.prisma
│   └── seed.ts
├── src/
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── page.tsx                    # Homepage
│   │   ├── search/
│   │   │   └── page.tsx
│   │   ├── council/[slug]/
│   │   │   └── page.tsx
│   │   ├── councillor/[slug]/
│   │   │   └── page.tsx
│   │   ├── committee/[slug]/
│   │   │   └── page.tsx
│   │   ├── organisation/[slug]/
│   │   │   └── page.tsx
│   │   ├── source/[id]/
│   │   │   └── page.tsx
│   │   ├── graph/
│   │   │   └── page.tsx
│   │   ├── who-represents-me/
│   │   │   └── page.tsx                # Postcode → ward, councillors
│   │   ├── planning/
│   │   │   ├── page.tsx                 # Planning tracker index
│   │   │   └── [id]/page.tsx           # Planning application detail
│   │   ├── methodology/
│   │   │   └── page.tsx
│   │   └── api/                        # Future API routes
│   ├── components/
│   │   ├── layout/
│   │   │   ├── AppShell.tsx
│   │   │   ├── Nav.tsx
│   │   │   └── Footer.tsx
│   │   ├── ui/                         # shadcn
│   │   ├── cards/
│   │   │   ├── CouncilCard.tsx
│   │   │   ├── CouncillorCard.tsx
│   │   │   ├── CommitteeCard.tsx
│   │   │   ├── OrganisationCard.tsx
│   │   │   └── SourceCard.tsx
│   │   ├── tables/
│   │   │   ├── DataTable.tsx
│   │   │   └── AttendanceTable.tsx
│   │   ├── filters/
│   │   │   ├── SearchFilters.tsx
│   │   │   └── GraphFilters.tsx
│   │   ├── evidence/
│   │   │   ├── EvidenceBadge.tsx
│   │   │   ├── SourceLink.tsx
│   │   │   └── RelationshipEvidence.tsx
│   │   ├── patterns/
│   │   │   └── DescriptiveNotice.tsx   # Neutral “pattern detected” only
│   │   └── planning/
│   │       ├── PlanningApplicationCard.tsx
│   │       └── PostcodeLookup.tsx
│   ├── lib/
│   │   ├── prisma.ts
│   │   ├── search.ts
│   │   ├── postcode.ts                  # Resolve postcode → ward/council
│   │   └── graph.ts                     # Graph explorer data
│   ├── ingestion/
│   │   ├── index.ts                     # Run all scrapers
│   │   ├── base.ts                      # Base scraper interface
│   │   └── councils/
│   │       ├── canterbury.ts
│   │       └── README.md                # How to add a council
│   └── types/
│       └── index.ts
├── public/
├── .env.example
├── next.config.js
├── tailwind.config.ts
├── package.json
└── README.md
```

---

## 2. Route plan (App Router)

| Route | Purpose |
|-------|--------|
| `/` | Homepage: value prop, postcode CTA, search, featured councils |
| `/search` | Global search (councillors, councils, committees, orgs, sources) |
| `/council/[slug]` | Council profile: wards, committees, stats, sources |
| `/councillor/[slug]` | Councillor: committees, attendance, interests, timeline |
| `/committee/[slug]` | Committee: members, meetings, linked applications |
| `/organisation/[slug]` | Organisation: planning apps, councils, councillor links |
| `/source/[id]` | Source document: excerpt, linked entities, download/cite |
| `/graph` | Graph explorer: council → committees → councillors → orgs (with filters) |
| `/who-represents-me` | Postcode in → ward, councillors, committees, attendance, interests |
| `/planning` | Planning tracker index (optional postcode filter) |
| `/planning/[id]` | Planning application: developer, committee, members, declared links |
| `/methodology` | How we collect data, neutrality, limitations |
| `/alerts` (later) | Manage follows (councillors, committees, applications) |
| `/journalist` (later) | Research filters (planning + interests, attendance, etc.) |
| `/api/...` (later) | Public API for councils, councillors, interests, planning, relationships |

---

## 3. Component inventory

### Layout
- **AppShell** — Header (logo, nav, search), main, footer.
- **Nav** — Links: Home, Search, Who Represents Me, Planning, Graph, Methodology.
- **Footer** — Methodology, Data quality, Contact, neutral disclaimer.

### Cards (reusable)
- **CouncilCard** — Name, type, ward count, link.
- **CouncillorCard** — Name, party, ward, committees snippet, link.
- **CommitteeCard** — Name, council, member count, link.
- **OrganisationCard** — Name, type, council/planning counts, link.
- **SourceCard** — Title, type, date, council, link.
- **PlanningApplicationCard** — Ref, address, developer, committee, status.

### Tables
- **DataTable** — Generic sortable/filterable table (shadcn Table).
- **AttendanceTable** — Councillor rows: meetings attended, %, by committee.

### Filters
- **SearchFilters** — Type (councillor/council/committee/org), council, date range.
- **GraphFilters** — Entity types, council, depth limit.

### Evidence (source-backed UI)
- **EvidenceBadge** — “Source: [name]” with link.
- **SourceLink** — Inline link to source document.
- **RelationshipEvidence** — “This link is from [Source X]” per edge.

### Patterns (descriptive only)
- **DescriptiveNotice** — “Pattern detected: 2 planning committee members have declared property-related roles.” No accusation.

### Planning / Who Represents Me
- **PostcodeLookup** — Input postcode → resolve ward + council.
- **PlanningApplicationCard** — As above.
- **CommitteeMembersList** — For planning app: members + declared interests linked to developer.

---

## 4. First-pass database models (summary)

- **Council** — name, slug, type, region, website.
- **Ward** — name, slug, councilId, postcodes (or link to Postcode table).
- **Person** — name, slug, party, councilId, wardId(s), imageUrl.
- **Committee** — name, slug, councilId, type (e.g. planning).
- **CommitteeMembership** — personId, committeeId, role, start/end.
- **Meeting** — committeeId, date, title, agendaUrl, minutesUrl.
- **AttendanceRecord** — meetingId, personId, status (present/absent).
- **RegisterOfInterest** — personId, sourceDocumentId, category, description, date.
- **Organisation** — name, slug, type, companiesHouseId.
- **SourceDocument** — title, url, type, councilId, publishedAt, excerpt.
- **RelationshipEdge** — fromEntity (type+id), toEntity (type+id), sourceDocumentId, label, directness.
- **PlanningApplication** — ref, councilId, address, developerOrgId, committeeId, status, sourceDocumentId.
- **Postcode** (optional) — postcode, wardId, councilId (for who-represents-me).

(Full Prisma schema in `prisma/schema.prisma`.)

---

## 5. First-pass UI wireframe descriptions

### Homepage
- Hero: “See who represents you and how local decisions are made.”
- Postcode input → CTA to Who Represents Me.
- Search bar.
- Short “What we show”: councils, councillors, committees, interests, planning, sources.
- Methodology / disclaimer link.

### Search
- Full-width search input; filters (type, council).
- Results: cards by type (councillor, council, committee, org, source); each card has evidence/source hint.

### Council profile
- Name, type, region; list of wards (links); list of committees (links).
- Stats: councillor count, meeting count, register coverage.
- “Where does this come from?” — source list.

### Councillor profile
- Name, party, ward(s), photo if any.
- Committees (with roles).
- Attendance: table by committee, %.
- Register of interests (with source links).
- Timeline (elected, committee joins, interest declarations) — optional first pass.
- “Sources” section.

### Committee profile
- Name, council, type.
- Members table (name, role, attendance %).
- Upcoming/past meetings (date, agenda/minutes links).
- If planning committee: linked planning applications (optional first pass).

### Organisation profile
- Name, type.
- Planning applications (count + list).
- Councils and meetings referenced.
- Councillors linked via declared interests (with source).
- “Sources” section.

### Source document page
- Title, type, council, date, URL.
- Excerpt or summary.
- “Linked entities”: councillors, orgs, meetings, planning apps (all with evidence).

### Graph explorer
- Force-directed or hierarchical: Council → Committees → Councillors → Organisations.
- Filters: council, entity type, depth.
- Click node → go to profile. Edges show “from [source]”.

### Who Represents Me
- Postcode input → fetch ward + council.
- Result: council name, ward name, list of councillors (cards) with committees, attendance %, declared interests.
- CTA to planning applications in ward (if data exists).

### Planning application page
- Ref, address, developer (org link), status.
- Committee that will decide (link) + members list.
- “Links detected”: e.g. “Councillor X declared employment with Y; Y has worked with developer Z” — descriptive only, with sources.
- Meeting(s) where decision will happen.
- “Request more information” → FOI/complaint generator (later).

---

## 6. Seed strategy

1. **One council** (e.g. Canterbury) — full hierarchy: 1 council, 5–10 wards, 15–20 councillors, 3–5 committees, 5–10 meetings, attendance for each, 20–30 register entries, 2–3 organisations, 1–2 planning applications.
2. **Source documents** — 5–10: register PDFs, meeting minutes, planning notice; each linked to entities.
3. **Relationship edges** — 15–30: person–committee, person–interest–organisation, organisation–planning, all with sourceDocumentId.
4. **Postcodes** — 3–5 sample postcodes mapping to wards (for who-represents-me demo).
5. **Deterministic** — use fixed IDs and slugs so URLs are stable; Faker or hand-written realistic names.

Run: `npx prisma db push` then `npx prisma db seed`.

---

## 7. Ingestion pipeline scaffolding

- **`ingestion/base.ts`** — Abstract class or interface: `fetch()`, `parse()`, `upsertCouncil()`, `upsertPerson()`, etc.; shared logging and error handling.
- **`ingestion/councils/canterbury.ts`** — Implements base; stubs for scraping council page, committees, members, meetings (or CSV/API if available).
- **`ingestion/councils/README.md`** — “How to add a council”: copy canterbury, implement fetch/parse for new council, register in `ingestion/index.ts`.
- **`ingestion/index.ts`** — `runAll()` or run by council slug; called from CLI script or cron later.
- No accusations; store only what’s on the source; link every fact to a SourceDocument.

---

## 8. Feature expansion (later milestones)

| # | Feature | When |
|---|--------|------|
| 1 | Planning Application Tracker (postcode, committee, developer, declared links) | After core pages |
| 2 | Who Represents Me (postcode → ward, councillors, attendance, interests) | After seed + council/councillor pages |
| 3 | Meeting alerts (follow councillor/committee/application; notify on agenda/vote) | After auth/follows |
| 4 | FOI / complaint generator (templates; user sends themselves) | After planning page |
| 5 | Local developer tracker (org page: applications, councils, meetings, councillors) | With organisation page |
| 6 | Council power map (graph: committees → councillors → orgs → planning) | With graph explorer |
| 7 | Attendance & accountability dashboard (councillor + council stats) | With councillor/council pages |
| 8 | Journalist mode (filters: planning + interests, attendance &lt; 60%, etc.) | After search + filters |
| 9 | Data quality indicators (coverage %, counts, “Where does this come from?”) | Methodology + footer |
| 10 | “Explain the data” layer (per-page source list, clickable) | Every profile page |
| 11 | Crowd correction (report error → moderated queue) | After launch |
| 12 | Developer / API access | When stable |
| 13 | Descriptive “pattern” notices only (no accusations) | With evidence components |
| 14 | Local news integration | Later |
| 15 | Timeline view (councillor: elected → committees → interests) | Councillor profile v2 |
| 16 | Ward-level dashboard | After ward data |
| 17 | Map view (wards, planning sites) | When geo data exists |
| 18 | Email digests | After alerts |
| 19 | FOI response database | Future |
| 20 | Influence graph + planning + evidence archive (combined power) | Ongoing |

---

## 9. Design principles (reminder)

- **Evidence-first** — Every relationship and fact links to a source document.
- **Neutral language** — Describe relationships; never frame as corruption or wrongdoing.
- **Descriptive notices** — “Pattern detected: …” only; no accusations.
- **Trust** — Methodology, data quality indicators, “Where does this come from?” on every page.
- **Modular ingestion** — One scraper per council; same base interface.

---

Next: use `LOCAL_TRACKER_TODO.md` for the step-by-step build order, and `prisma/schema.prisma` (in a new `local-tracker` folder or repo) for the full schema.
