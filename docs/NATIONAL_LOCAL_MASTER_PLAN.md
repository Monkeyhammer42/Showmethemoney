# National ↔ local influence + Companies House — master plan

**Status:** planning only — implement after sign-off.  
**Stack:** existing monorepo (`artifacts/web`, `artifacts/api-server`, `lib/db`, `scripts`).  
**Companion:** [NATIONAL_LOCAL_LINKED_PLAN.md](./NATIONAL_LOCAL_LINKED_PLAN.md) (short rationale); **this file is the implementation spec.**

---

## Table of contents

1. [Vision and principles](#1-vision-and-principles)  
2. [Glossary](#2-glossary)  
3. [Current vs target](#3-current-vs-target)  
4. [Data model (full)](#4-data-model-full)  
5. [Record types and scope](#5-record-types-and-scope)  
6. [Companies House](#6-companies-house)  
7. [Person identity and linking](#7-person-identity-and-linking)  
8. [Organisation and planning resolution](#8-organisation-and-planning-resolution)  
9. [API specification](#9-api-specification)  
10. [UI routes and pages](#10-ui-routes-and-pages)  
11. [Graph and analytics](#11-graph-and-analytics)  
12. [Ingestion and admin](#12-ingestion-and-admin)  
13. [Review queue and corrections](#13-review-queue-and-corrections)  
14. [Seed and test data](#14-seed-and-test-data)  
15. [Implementation phases](#15-implementation-phases)  
16. [Non-goals](#16-non-goals)  
17. [Risks, legal, env](#17-risks-legal-env)  
18. [Open decisions](#18-open-decisions)

---

## 1. Vision and principles

**Vision:** One product where users trace **influence from national to local**: Westminster records (donations, register, travel, APPGs) connect to **councils, councillors, committees, planning**, and to **Companies House** officers/PSCs on the same legal entities.

**Principles (non-negotiable):**

| Principle | Implication |
|-----------|-------------|
| Evidence-backed | Every edge has a `source_id` and/or import run; user can open “why we show this”. |
| Neutral | Descriptive copy; no “corruption” framing. |
| Honest uncertainty | Fuzzy links = `confidence_band` + `review_status`; UI distinguishes “declared” vs “possible match”. |
| Single graph | National and local are **scopes**, not separate products. |

---

## 2. Glossary

| Term | Meaning |
|------|---------|
| **Scope** | `national` \| `local` \| `both` (computed) for filtering. |
| **Mandate** | A person’s role in time: MP, councillor, committee member. |
| **CH** | Companies House (UK registrar). |
| **PSC** | Person with significant control. |
| **Candidate link** | Inferred person↔person or person↔CH officer; pending review. |

---

## 3. Current vs target

| Area | Today | Target |
|------|--------|--------|
| People | MPs (Westminster fields on `people`) | Same table + **roles** (councillor, etc.) via join tables |
| Orgs | `companies_house_id` optional | CH sync, planning applicant resolution |
| Records | donation, interest, travel, APPG | + local register, planning links, attendance, **CH-derived** rows |
| Sources | EC, register, travel, APPG | + `companies_house`, council scrapers, manual |
| Relationships | person↔org, person↔appg | + planning↔org, committee↔person, **officer edges from CH** |
| UI | National profiles | + `/local/*`, cross-links from national pages |

---

## 4. Data model (full)

### 4.1 Local government core

**`councils`**

| Column | Type | Notes |
|--------|------|--------|
| id | serial PK | |
| slug | text unique | URL-safe |
| name | text | Display |
| country | text | e.g. England |
| gss_code | text nullable | ONS / GSS where known |
| tier | text nullable | county / district / unitary / etc. |
| website_url | text nullable | |
| created_at, updated_at | timestamp | |

**`wards`**

| Column | Type | Notes |
|--------|------|--------|
| id | serial PK | |
| council_id | FK councils | |
| slug | text | Unique per council (composite unique with council_id) |
| name | text | |
| gss_code | text nullable | |
| created_at, updated_at | timestamp | |

**`council_memberships`** (person holds local office)

| Column | Type | Notes |
|--------|------|--------|
| id | serial PK | |
| person_id | FK people | |
| council_id | FK councils | |
| ward_id | FK wards nullable | Whole-council if null |
| role | text | councillor, mayor, etc. |
| party | text nullable | As declared locally |
| valid_from, valid_to | date nullable | Open-ended if to null |
| source_id | FK sources | Provenance for list |
| created_at, updated_at | timestamp | |

**`committees`**

| Column | Type | Notes |
|--------|------|--------|
| id | serial PK | |
| council_id | FK councils | |
| slug | text | Unique per council |
| name | text | e.g. Planning committee |
| committee_type | text nullable | planning, licensing, … |
| created_at, updated_at | timestamp | |

**`committee_memberships`**

| Column | Type | Notes |
|--------|------|--------|
| id | serial PK | |
| committee_id | FK committees | |
| person_id | FK people | |
| role | text nullable | chair, member |
| valid_from, valid_to | date nullable | |
| source_id | FK sources | |
| created_at, updated_at | timestamp | |

**`meetings`** (optional v1.5)

| id, committee_id, meeting_date, title, source_url, source_id |

**`attendance_records`** (optional v1.5)

| id, meeting_id, person_id, attended boolean, source_id |

---

### 4.2 Planning

**`planning_applications`**

| Column | Type | Notes |
|--------|------|--------|
| id | serial PK | |
| council_id | FK councils | |
| reference | text | Council’s ref; **unique per council** |
| title | text nullable | |
| address_text | text nullable | |
| applicant_raw | text | As published |
| organisation_id | FK organisations nullable | Resolved legal entity |
| status | text nullable | submitted, approved, … |
| decided_at | date nullable | |
| source_url | text nullable | |
| source_id | FK sources | |
| created_at, updated_at | timestamp | |

**`planning_application_links`** (optional)

Link application ↔ people (agent, objector) via `records` + relationships preferred; use this only if many-to-many metadata needed.

---

### 4.3 People extensions (minimal change to `people`)

Keep **`people`** as canonical individual. Add nullable fields only if needed:

| Optional column | Purpose |
|-----------------|--------|
| `date_of_birth_month` / `year` | **Do not store** unless legally necessary; CH PSC has month/year — store on **match candidate** only. |

Prefer **not** bloating `people`: use join tables for roles.

**`person_roles`** (optional normalisation)

If you want a single query “all hats”:

| person_id, role_kind (mp \| councillor \| candidate), council_id nullable, valid_from, valid_to |

Can be **derived** from `council_memberships` + Westminster fields on person for v1.

---

### 4.4 Person linking (national ↔ local same human)

**`person_link_suggestions`** (review before merge)

| Column | Type | Notes |
|--------|------|--------|
| id | serial PK | |
| person_id_a | FK people | |
| person_id_b | FK people | |
| reason | text | same_name_same_area, admin_merge, ch_officer_match, … |
| confidence_band | enum | low / medium / high |
| review_status | enum | unreviewed / accepted / rejected |
| source_id | FK sources nullable | |
| created_at | timestamp | |

**`person_merges`** (after accept: optional hard merge)

Either:

- **Soft:** mark `people.merged_into_id` and redirect queries, **or**
- **Hard:** reassign FKs (risky); recommend **soft** for v1.

**Decision for v1:** Start with **person_link_suggestions** only; UI shows “possibly same as” without merging rows until accepted.

---

### 4.5 Companies House persistence

**`ch_import_runs`**

| id, started_at, completed_at, status, error_message, triggered_by |

**`ch_company_cache`**

| Column | Type | Notes |
|--------|------|--------|
| id | serial PK | |
| company_number | text unique | Normalised 8-digit |
| profile_json | jsonb | Last successful profile |
| officers_json | jsonb nullable | Last officers list |
| pscs_json | jsonb nullable | Last PSCs |
| fetched_at | timestamp | |
| etag / ch_etag | text nullable | If API supports |

**`ch_officers`** (normalised rows for querying)

| Column | Type | Notes |
|--------|------|--------|
| id | serial PK | |
| company_number | text | FK logical to org |
| ch_officer_id | text | CH’s officer appointment id / link |
| name | text | As CH |
| officer_role | text | director, secretary, … |
| appointed_on, resigned_on | date nullable | |
| raw_fragment | jsonb nullable | |
| fetched_at | timestamp | |

**`ch_psc_individuals`** (natural person PSCs)

| company_number, ch_psc_id, name, notified_on, ceased_on, dob_month, dob_year (int nullable), raw json |

**Link to app person**

**`ch_person_matches`**

| id, ch_officer_id OR ch_psc_row_id, person_id nullable, organisation_id (context), match_score numeric, match_method text, review_status, source_id (CH import) |

Edges: **person → organisation** as `officer_of` / new relation `psc_of` **only** when `review_status = human_checked` or high-confidence policy agreed; until then show via **`ch_person_matches`** UI only.

**Extend `relation_type` enum** (migration):

- `director_of` (synonym or alias of officer_of for CH clarity) **or** reuse `officer_of` with label “Director (CH)”.
- `psc_of` for PSC individuals.

**Extend `entity_type`** if graph needs CH-only nodes: **not recommended** — always anchor to `person` or `organisation`.

---

### 4.6 Records strategy

**Option chosen for plan:** **Extend `records`** and `record_type` enum.

New `record_type` values (examples):

| Value | Scope | Purpose |
|-------|--------|---------|
| `local_register_entry` | local | Councillor declared interest |
| `planning_application` | local | Snapshot row linking to planning_applications.id (detail table) |
| `committee_membership` | local | Optional if not only in join table |
| `ch_officer_snapshot` | national/local | Optional thin row pointing at ch_officers |

Alternatively keep **only** join tables for committee membership and use **records** for human-readable timeline rows that need a **source document**.

**Extend `records`** nullable FKs:

| Column | Purpose |
|--------|---------|
| council_id | FK councils |
| planning_application_id | FK planning_applications |
| committee_id | FK committees |

**`record_type` migration** must be additive; backfill not required.

---

### 4.7 Sources

Add source rows per council scraper / CH:

- `source_type = companies_house`, name e.g. “Companies House API (company 12345678)”.

---

## 5. Record types and scope

| User story | Record / table |
|------------|----------------|
| Councillor declared gift | `local_register_entry` + detail table + source |
| Planning app published | `planning_applications` + optional `record` for timeline |
| CH director | `ch_officers` + match pipeline |
| MP donation | existing `donation` |

**Search index:** extend autocomplete/search to include councils, wards, planning refs, councillors (people with membership).

---

## 6. Companies House

### 6.1 API usage (reference)

- Base: `https://api.company-information.service.gov.uk`
- Auth: HTTP Basic, key as username, empty password.
- Endpoints (indicative): company profile, officers list, PSCs, company search.

### 6.2 Rate limits

Implement: **token bucket** in worker, **cache** in `ch_company_cache`, **do not** refetch same company within N hours unless forced.

### 6.3 Pipelines

1. **By organisation:** If `organisations.companies_house_id` set → fetch profile + officers + PSCs → upsert `ch_officers`, cache JSON.
2. **By interest text:** Parse company name from register → CH search API → user picks or auto highest match → set org CH id → pipeline 1.
3. **Person match:** For person P and company C, compare P.name to each officer in C → insert `ch_person_matches` with score; top above threshold → review queue.

### 6.4 Matching score (v1)

- Normalise: lowercase, strip titles, collapse whitespace.
- Token overlap + optional Levenshtein.
- Never auto-`human_checked` from name alone unless policy says otherwise (default: **never**).

---

## 7. Person identity and linking

1. **Councillor** = `people` row + `council_memberships`.  
2. **Also MP** = second path: either same `people.id` (after merge) or `person_link_suggestions` until merged.  
3. **UI:** MP profile shows “Local roles” block listing memberships via `person_id`.  
4. **Councillor profile** shows “National records” if same `person_id` as linked MP.

---

## 8. Organisation and planning resolution

1. **Planning applicant_raw** → try match `organisations.name` / slug / CH search.  
2. On match → set `planning_applications.organisation_id`.  
3. Org profile → section “Planning applications (local)” from join.

---

## 9. API specification

Prefix **`/api`** unless noted. All JSON; Zod validation where rest of app does.

### 9.1 Local discovery

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/local/councils` | List councils (paginate, search q) |
| GET | `/api/local/councils/:slug` | Council detail + stats |
| GET | `/api/local/councils/:slug/wards` | Wards |
| GET | `/api/local/councils/:slug/members` | Current councillors |
| GET | `/api/local/councils/:slug/committees` | Committees |
| GET | `/api/local/councils/:slug/planning` | Recent applications |

### 9.2 Councillor (local)

| GET | `/api/local/people/:slug` or reuse `/api/people/:slug` extended | Profile + memberships + committees + national records if same person |

**Decision:** Prefer **extend existing** `GET /api/people/:slug` with `memberships`, `planningLinks`, `chMatches` when present — avoids duplicate person APIs.

### 9.3 Planning

| GET | `/api/local/planning/:id` | Application detail + linked org + people |
| GET | `/api/local/search` | q across councils, people, planning refs |

### 9.4 Companies House

| POST | `/api/admin/companies-house/refresh/:organisationId` | Trigger fetch (auth later) |
| GET | `/api/organisations/:id/companies-house` | Profile summary + officers list from DB |
| GET | `/api/organisations/:id/ch-matches` | Pending person matches for review |

### 9.5 Person links

| GET | `/api/people/:slug/link-suggestions` | Admin/researcher |
| POST | `/api/admin/person-links` | Accept/reject |

(OpenAPI updates per existing `lib/api-spec` convention.)

---

## 10. UI routes and pages

| Route | Page purpose |
|-------|----------------|
| `/local` | Local home: search council / postcode CTA |
| `/local/councils` | Directory |
| `/local/council/:slug` | Council profile: wards, members, committees, planning teaser |
| `/local/council/:slug/planning` | Planning list |
| *(councillor profile)* | **§18 D1:** use **`/person/:slug`** only (National \| Local). No separate councillor URL for the same person. |
| `/local/planning/:id` | Application detail |
| `/local/committee/:id` | Committee + members |

**Nav:** Scope switcher “National | Local” in header.

**Cross-links:**

- Person: “Westminster” / “Local council” tabs.  
- Organisation: “Donations & interests” / “Companies House” / “Local planning”.  
- Planning: link to org, council, people.

**Components (new / extended):**

- `CouncilCard`, `WardList`, `CouncillorRow`, `PlanningApplicationCard`, `ChOfficersTable`, `PersonLinkSuggestionBanner`, `ScopeToggle`.

---

## 11. Graph and analytics

- **Extend** `getGraphPath` / shared intermediaries to include:
  - person → org (CH officer) when relationship exists
  - org → planning_application (via FK)
  - person → council (membership) as lightweight edge type **or** synthetic edges from memberships

- **Filters:** `scope=national|local|all`, `include_ch=1`.

- **Analytics:** defer “local burst” etc. until v2; v1 = path + list views.

---

## 12. Ingestion and admin

| Job | Trigger |
|-----|---------|
| CH company refresh | Manual admin + nightly for orgs with CH id |
| Council member scrape | Per-council module in `scripts/src/ingestion/local/` |
| Planning feed | Per-council or manual CSV import v1 |

Reuse **ingestion_runs** pattern where possible; new `ingestion_kind` or table `local_ingestion_runs`.

---

## 13. Review queue and corrections

- **Existing** review queue: extend with types `ch_person_match`, `person_link_suggestion`, `planning_org_resolution`.  
- Actions: Accept / Reject / Defer.  
- Audit: who, when (optional `review_notes`).

---

## 14. Seed and test data

- **`SEED_PROFILE=local-demo`:** 1 council, 2 wards, 4 councillors (1 overlaps name with seeded MP for link demo), 1 committee, 2 planning apps (1 linked org), 1 org with CH id (mock CH in test or use sandbox company number).  
- **Tests:** API tests for council profile, CH cache read, match suggestion list (mocked CH in unit tests).

---

## 15. Implementation phases

| Phase | Deliverable | Acceptance criteria |
|-------|-------------|---------------------|
| **P0** | Schema migrations: councils, wards, memberships, committees, committee_memberships, planning_applications, ch_company_cache, ch_officers, ch_psc_individuals, ch_person_matches, person_link_suggestions; enum extensions | `pnpm db push` clean on empty DB |
| **P1** | Seed `local-demo`; queries in `lib/db` for council + person extended profile | Seed idempotent; API returns council + members |
| **P2** | API routes P0–P2 from §9; extend `GET /people/:slug` | Postman/curl happy paths |
| **P3** | Web: `/local`, council page, planning detail, person tab Local | Click-through demo |
| **P4** | CH script: fetch by company number, populate cache + ch_officers | One real CH key on staging |
| **P5** | CH match pipeline + review queue entries | At least one suggested match visible |
| **P6** | Graph scope filter | Path includes local edge |
| **P7** | First council scraper OR CSV import for members | One real council optional |

---

## 16. Non-goals (v1)

- Live email alerts.  
- Full UK postcode → ward geocoder (use external API or manual council pick v1).  
- Automatic person merge without review.  
- Storing full CH bulk dump.

---

## 17. Risks, legal, env

| Item | Note |
|------|------|
| CH API T&Cs | Use per developer registration; attribute CH as source. |
| GDPR | Minimise PII; CH data is public register; be careful combining with sensitive inferences. |
| Defamation | Neutral UI; methodology page updated. |
| Env | `COMPANIES_HOUSE_API_KEY`, existing `DATABASE_URL`. |

---

## 18. Open decisions

**Locked (defaults chosen for implementation).**

| # | Question | Options | Decision |
|---|----------|---------|----------|
| D1 | Separate `/person` vs `/local/councillor` for same slug? | Single `/person/:slug` vs split | **Single `/person/:slug`.** Councillor and committee roles appear on the same profile (tabs or sections: National \| Local). Council member lists link to `/person/:slug` when the row is linked to `people`; unlinked roster rows show name + “not in graph” until matched. **No** separate canonical URL for the same identity. Optional: `/local/councillor/:slug` → **301** to `/person/:slug` only if legacy links exist. |
| D2 | Auto-create `people` for unmatched CH officers? | Yes synthetic / No | **No.** Keep officers in `ch_officers` (and PSC rows as appropriate). Surface possible matches via `person_link_suggestions` / review queue; create or attach `people` only on **approved** merge or when ingesting a known person (MP/councillor). Avoid thousands of synthetic `people` that fragment search and duplicate names. |
| D3 | Planning v1: scrape vs CSV | | **CSV first.** v1 planning apps and key fields via operator-uploaded CSV (or manual seed in `local-demo`) with documented column mapping. **Scrapers** are a later phase (e.g. P7) once schema/API are stable and per-source ToS/legal are clear—not the default path for first usable data. |

---

**End of master plan.** Implementation tickets should reference **§4** (tables), **§9** (API), **§10** (UI), **§15** (phase).
