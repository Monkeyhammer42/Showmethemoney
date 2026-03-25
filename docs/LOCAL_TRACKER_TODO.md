# UK Local Influence Tracker — TODO (build order)

Use with `docs/LOCAL_INFLUENCE_TRACKER_PLAN.md` and `local-tracker/prisma/schema.prisma`.

---

## Phase 1: Foundation

- [ ] **1.1** Create Next.js app in `local-tracker/` (App Router, TypeScript, Tailwind).
- [ ] **1.2** Add Prisma, configure `DATABASE_URL`, run `prisma generate`.
- [ ] **1.3** Run `prisma db push` (or migrate) to create tables.
- [ ] **1.4** Implement seed script: one council (e.g. Canterbury), wards, people, committees, memberships, meetings, attendance, register of interests, organisations, source documents, relationship edges, 1–2 planning applications, sample postcodes.
- [ ] **1.5** Run seed and verify data in DB.

---

## Phase 2: App shell and navigation

- [ ] **2.1** Layout: root layout with font and Tailwind.
- [ ] **2.2** AppShell: header (logo, nav, search link), main slot, footer (methodology, disclaimer).
- [ ] **2.3** Nav: Home, Search, Who Represents Me, Planning, Graph, Methodology.
- [ ] **2.4** Install and wire shadcn/ui (Button, Card, Input, Table, etc.) where needed.

---

## Phase 3: Core pages (in order)

- [ ] **3.1** Homepage: hero, postcode CTA → Who Represents Me, search bar, “What we show”, methodology link.
- [ ] **3.2** Search page: full-text/search by type (councillor, council, committee, org, source); reuse cards.
- [ ] **3.3** Council profile: `/council/[slug]` — name, type, wards, committees, basic stats, source list.
- [ ] **3.4** Councillor profile: `/councillor/[slug]` — name, party, ward, committees, attendance table, register of interests with source links, “Sources” section.
- [ ] **3.5** Committee profile: `/committee/[slug]` — name, council, members table, meetings list (agenda/minutes links).
- [ ] **3.6** Organisation profile: `/organisation/[slug]` — name, type, planning apps, councils/meetings, councillors linked via interests (with sources).
- [ ] **3.7** Source document page: `/source/[id]` — title, type, council, date, URL, excerpt, linked entities (with evidence).
- [ ] **3.8** Graph explorer: `/graph` — council → committees → councillors → organisations; filters (council, type); edges show source; click node → profile.

---

## Phase 4: Reusable components

- [ ] **4.1** Cards: CouncilCard, CouncillorCard, CommitteeCard, OrganisationCard, SourceCard (all with link and optional evidence badge).
- [ ] **4.2** DataTable (generic) and AttendanceTable (meetings attended, %).
- [ ] **4.3** SearchFilters (type, council), GraphFilters (entity type, council, depth).
- [ ] **4.4** Evidence: EvidenceBadge, SourceLink, RelationshipEvidence (per edge).
- [ ] **4.5** DescriptiveNotice: neutral “Pattern detected: …” only (no accusations).

---

## Phase 5: Planning and Who Represents Me

- [ ] **5.1** Who Represents Me: `/who-represents-me` — postcode input, resolve ward + council, show councillors (cards), committees, attendance %, declared interests.
- [ ] **5.2** Planning index: `/planning` — list planning applications (optional postcode filter); PlanningApplicationCard.
- [ ] **5.3** Planning application page: `/planning/[id]` — ref, address, developer (org), committee, members list; “Links detected” (e.g. councillor X declared Y; Y linked to developer) — descriptive only, with sources; meeting(s) where decision will happen.
- [ ] **5.4** PostcodeLookup component (reuse on homepage and Who Represents Me).

---

## Phase 6: Methodology and trust

- [ ] **6.1** Methodology page: how we collect data, neutrality, limitations, “Where does this come from?”.
- [ ] **6.2** Data quality indicators (e.g. coverage %, counts) on methodology or footer.
- [ ] **6.3** “Explain the data” on each profile: collapsible or inline “Sources” with clickable links.

---

## Phase 7: Ingestion scaffolding

- [ ] **7.1** `ingestion/base.ts`: base scraper interface (fetch, parse, upsert helpers), shared logging.
- [ ] **7.2** `ingestion/councils/canterbury.ts`: stub implementation (or minimal real scrape).
- [ ] **7.3** `ingestion/index.ts`: run all / run by council slug; CLI script (e.g. `pnpm ingest`).
- [ ] **7.4** `ingestion/councils/README.md`: how to add a new council scraper.

---

## Phase 8: Later features (backlog)

- [ ] **8.1** Meeting alerts: follow councillor/committee/application; notify on new agenda/vote (requires auth/notifications).
- [ ] **8.2** FOI / complaint generator: “Request more information” → pre-filled FOI/complaint template (user sends).
- [ ] **8.3** Local developer tracker: org page enhancements (applications across councils, meetings, councillors).
- [ ] **8.4** Council power map: graph enhancements (clusters, “who sits on most committees”).
- [ ] **8.5** Attendance & accountability dashboard: councillor/council stats view.
- [ ] **8.6** Journalist mode: filters (planning + interests, attendance &lt; 60%, orgs in &gt;10 applications).
- [ ] **8.7** Crowd correction: report error → moderated queue.
- [ ] **8.8** Public API: `/api/councils`, `/api/councillors`, `/api/interests`, `/api/planning`, `/api/relationships`.
- [ ] **8.9** Timeline view for councillor (elected → committees → interests).
- [ ] **8.10** Ward-level dashboard.
- [ ] **8.11** Map view (wards, planning sites).
- [ ] **8.12** Email digests (weekly local update).
- [ ] **8.13** FOI response database (public archive).
- [ ] **8.14** Local news integration.

---

## Checklist summary

- **Phase 1:** 5 items (project + Prisma + seed)
- **Phase 2:** 4 items (shell + nav + shadcn)
- **Phase 3:** 8 items (all core pages)
- **Phase 4:** 5 items (components)
- **Phase 5:** 4 items (Who Represents Me + planning)
- **Phase 6:** 3 items (methodology + trust)
- **Phase 7:** 4 items (ingestion)
- **Phase 8:** 14 items (backlog)

Start with 1.1 and work down; Phase 8 can be prioritised after MVP is stable.
