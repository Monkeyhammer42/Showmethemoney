# MVP status

Last updated: 18 December 2026.

| MVP item | Status | Where |
|---|---|---|
| Person, Organisation entities | Built | `lib/db/src/schema/people.ts`, `organisations.ts` |
| **Role** entity | Built | `lib/db/src/schema/person-roles.ts`; importer `import:parliament-roles` |
| Event entity | Built | Dated events on both profiles: roles began/ended, joined/left the House, company incorporated/dissolved, officers appointed/resigned. Built from roles and Companies House data (`lib/db/src/queries/events.ts`, `/api/people/:slug/events`). Each links to its source; name-only Companies House matches are labelled inferred. |
| Possible duplicates flagged, never auto-merged on name | Built | `entity_duplicate_suggestions`; review at `/admin/verification` |
| UK Parliament: MPs, roles, committees | Built | `import:parliament-members`, `import:parliament-roles` |
| Electoral Commission donations | Built | `import:ec` (uses EC donor and recipient IDs). Parties, members' associations and third-party campaigners are stored as **organisations** (`records.recipient_organisation_id`); only individual recipients (MPs, councillors, mayors…) are people. Older wrongly-saved "party people" are converted automatically on the next import. Donations with no donor name are kept with a "not publicly available" label. |
| Companies House: companies, directors, PSCs | Built | `import:companies-house` (needs a free key) |
| Person and organisation profile pages | Built | `/person/:slug`, `/organisation/:slug` |
| Timeline with date-range filter | Built | From/To dates and presets on both profiles; shareable as `?from=&to=` |
| Every data point links to its source | Built | records → sources; roles and Companies House items link to parliament.uk and Companies House |
| Data-gap labels | Built | `artifacts/web/src/lib/dataGaps.ts` |
| Verified vs inferred marked separately | Built | Roles: "Verified" (Parliament ID). Companies House name matches: "Inferred — name match only" until a reviewer confirms them. |
| Neutral wording, no scores or rankings | Built | Site name changed from "money=influence". Lists are ordered by date or A–Z, never by amount. The search score is no longer returned. |
| Keys only in `.env` | Built | `.env` is git-ignored; see `.env.example` |
| Unreviewed register data shown honestly | Built | Labelled "From official register — not individually reviewed". Only a person reviewing a row sets "Reviewed by a person". Unreviewed manual entries and disputed rows stay hidden. |

## Added December 2026
| Feature | Where |
|---|---|
| Download a profile's records as a spreadsheet (CSV) | Button under each profile timeline; `/api/people/:slug/records.csv`, `/api/organisations/:slug/records.csv` |
| "Data last updated" per source | Site footer and each profile; `/api/data-freshness` (from the new `import_log` table, falling back to `sources.last_success_at`) |
| What's new | `/whats-new` — records added in the last 7/30/90 days, ordered by when they were added |
| Find your MP by postcode | Home page and `/local/who-represents-me`; uses UK Parliament's public constituency search. Postcodes are not stored. |
| Admin Imports page | `/admin/imports` — last run, result and rows added for each source, plus rows that failed |
| Import log | `scripts/src/import-full.ts` writes one `import_log` row per step |

## How matching works now
1. **Identifier first.** Parliament member ID, EC donor/recipient ID and Companies House number are treated as verified.
2. **No identifier.** An entry is reused only when the *exact same name* already appeared in the *same register*. Names are never matched across registers.
3. **Anything else** creates a new entry. Same or similar names are written to the review queue. A person merges them or marks them as different, and merging moves every linked record.

## Design and accessibility
- **Look:** GOV.UK-inspired (black header, bold plain type, blue underlined links, yellow focus) with a 2000s desktop touch: blue "window" title bars, bevelled toolbar buttons. It deliberately uses no crown, no GOV.UK name and no GDS Transport font, and says "This is not a government website" on every page.
- **Building blocks:** `artifacts/web/src/index.css` (colours, `.win`, `.btn-bevel`, `.btn-primary`, focus styles) and `Window` in `components/shared.tsx`.
- **Accessibility:** skip link, visible keyboard focus everywhere, page zoom allowed, labelled form fields, reduced-motion respected, mobile menu. An automated axe check (WCAG 2.1 AA) passes on the main public and admin pages. A manual screen-reader test is still worth doing.

## Connections map
`components/ConnectionGraph.tsx` (used on profiles and at `/graph-explorer`).
- The profile sits in the middle. Directly linked entities sit on the first ring (grouped by type, then A–Z); entities two steps away sit on the next ring, next to what links them. Same picture every time.
- Type is shown by colour **and** shape (person ●, organisation ■, APPG ◆), and every entity is labelled. Colours are colour-blind checked.
- Solid line = from an official record. Dashed line = inferred (e.g. name match only). Lines are neutral grey: they show a record exists, nothing more.
- Click or press Enter on an entity to highlight its links; click a line for its evidence. "List" shows the same links as a table (the text alternative).
- Ctrl + scroll zooms; normal scrolling no longer gets trapped by the map.

## Out of MVP scope (left in place, not extended)
Influence paths ("Find path" on the connections map page), pattern panels, network insights, councils and planning, government contracts and the query builder are still in the code. They were reworded for neutrality, but not otherwise reviewed. Three automated tests for path-finding and pattern features were already failing and are marked skipped (`artifacts/api-server/src/tests/analytics-api.test.ts`).

## Open decisions
1. ~~How unreviewed data appears publicly~~ — **decided:** official-register rows are shown labelled "From official register — not individually reviewed"; only a person's review sets "Reviewed by a person".
2. **Electoral Commission recipients.** Parties and other regulated entities are currently stored as *people*. They should probably be organisations.
3. **Site name.** "UK Political Interests Tracker" is a neutral placeholder; change it in `artifacts/web/src/lib/site.ts`.
4. **Existing data.** Data imported before these changes was merged by name. A fresh re-import is recommended (see `docs/HOSTING.md`).
