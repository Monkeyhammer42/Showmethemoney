# MVP status

Last updated: 18 December 2026.

| MVP item | Status | Where |
|---|---|---|
| Person, Organisation entities | Built | `lib/db/src/schema/people.ts`, `organisations.ts` |
| **Role** entity | Built | `lib/db/src/schema/person-roles.ts`; importer `import:parliament-roles` |
| Event entity | Partly | `events` table exists but isn't populated yet. Timelines are built from records and roles. |
| Possible duplicates flagged, never auto-merged on name | Built | `entity_duplicate_suggestions`; review at `/admin/verification` |
| UK Parliament: MPs, roles, committees | Built | `import:parliament-members`, `import:parliament-roles` |
| Electoral Commission donations | Built | `import:ec` (now uses EC donor and recipient IDs where present) |
| Companies House: companies, directors, PSCs | Built | `import:companies-house` (needs a free key) |
| Person and organisation profile pages | Built | `/person/:slug`, `/organisation/:slug` |
| Timeline with date-range filter | Built | From/To dates and presets on both profiles; shareable as `?from=&to=` |
| Every data point links to its source | Built | records → sources; roles and Companies House items link to parliament.uk and Companies House |
| Data-gap labels | Built | `artifacts/web/src/lib/dataGaps.ts` |
| Verified vs inferred marked separately | Built | Roles: "Verified" (Parliament ID). Companies House name matches: "Inferred — name match only" until a reviewer confirms them. |
| Neutral wording, no scores or rankings | Built | Site name changed from "money=influence". Lists are ordered by date or A–Z, never by amount. The search score is no longer returned. |
| Keys only in `.env` | Built | `.env` is git-ignored; see `.env.example` |

## How matching works now
1. **Identifier first.** Parliament member ID, EC donor/recipient ID and Companies House number are treated as verified.
2. **No identifier.** An entry is reused only when the *exact same name* already appeared in the *same register*. Names are never matched across registers.
3. **Anything else** creates a new entry. Same or similar names are written to the review queue. A person merges them or marks them as different, and merging moves every linked record.

## Out of MVP scope (left in place, not extended)
Graph explorer / influence paths, pattern panels, network insights, councils and planning, government contracts and the query builder are still in the code. They were reworded for neutrality, but not otherwise reviewed. Three automated tests for path-finding and pattern features were already failing and are marked skipped (`artifacts/api-server/src/tests/analytics-api.test.ts`).

## Open decisions
1. **How unreviewed data appears publicly.** Imports start as *auto-ingested*, and public pages only show reviewed rows. With tens of thousands of official-register rows, manual review won't keep up, and `bulk-approve` would wrongly label rows "Human checked". Suggested: show auto-ingested rows from official registers, labelled "From official register — not individually reviewed".
2. **Electoral Commission recipients.** Parties and other regulated entities are currently stored as *people*. They should probably be organisations.
3. **Site name.** "UK Political Interests Tracker" is a neutral placeholder; change it in `artifacts/web/src/lib/site.ts`.
4. **Existing data.** Data imported before these changes was merged by name. A fresh re-import is recommended (see `docs/HOSTING.md`).
