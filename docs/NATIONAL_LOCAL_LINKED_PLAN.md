# National ↔ local influence + Companies House — integration plan

**Full implementation spec:** [NATIONAL_LOCAL_MASTER_PLAN.md](./NATIONAL_LOCAL_MASTER_PLAN.md) (data model, APIs, UI, phases, CH pipeline). This file is the short **why / what** summary.

---

This doc sits **inside the existing Showmethemoney monorepo** (Vite web + Express API + Drizzle/Postgres). The local council tracker is not a separate app: **influence is modelled as one linked graph** from national (MPs, parties, donations, registers) down to local (councils, wards, councillors, committees, planning).

Design principles (unchanged):

- Evidence-backed edges only; every link points at a **source** or **import run** you can inspect.
- Neutral language; descriptive patterns, not accusations.
- **Confidence** on fuzzy links (e.g. name match to Companies House officer).

---

## 1. Why “all linked”

Users care about questions like:

- This **MP** also sits as a **councillor** (or did) — show both timelines and shared orgs.
- This **donor org** (national register) is the same **Ltd** as a **planning applicant** or **contractor** named locally.
- This **councillor’s** declared interest matches a **Companies House PSC/officer** record for company X.

So we need:

| Concept | Role |
|--------|------|
| **Person** | One canonical row per real individual where possible, with **roles** (MP, councillor, candidate, etc.) |
| **Organisation** | Already has `companies_house_id`; extend usage for CH sync |
| **Relationship edges** | National records + local records + **CH-derived** edges share the same `relationships`-style pattern |
| **Scope** | `national` / `local` (and later `both`) on entities and records for filtering UI, not duplicate silos |

---

## 2. Identity linking (national ↔ local)

### 2.1 Person unification

- **Option A (recommended):** single `people` table with optional fields: `chamber`, `constituency`, plus new nullable FKs or join tables for **local mandates** (council membership, ward).
- **Option B:** `people` + `person_identities` / `person_external_ids` (e.g. `type`: `parliament_member`, `councillor`, `companies_house_officer`) storing external refs and **link rows** when the same human is inferred.

Start with **explicit links** only where data is strong:

- Same name + same council area + official “also MP” lists (manual or scraped).
- User/admin **confirmed merge** (corrections queue).

Store **inferred** same-person links as `relationships` or a dedicated `person_links` table with `confidence_band`, `source_id`, `review_status`.

### 2.2 Organisation unification

- You already store **Companies House company number** on organisations.
- Local “developer name” strings → **match or create** `organisations` row keyed by CH number when import finds a hit.
- Planning applicant names → normalise to org slug + CH id when possible.

### 2.3 Graph / explorer

- Extend graph queries to traverse: **person → org (donation/register)** and **person → org (CH officer)** and **councillor → council → planning app → org**.
- UI: filter by **layer** (national only / local only / both) but **one graph** when “show full influence”.

---

## 3. Companies House import

### 3.1 What the API allows (UK)

- **Company profile** (name, status, SIC, registered office).
- **Officers** (directors; names, roles, appointed/ceased dates).
- **Persons with significant control (PSCs)** where disclosed.

Requires a **Companies House API key** (free tier; rate limits). Store key in env; never commit.

### 3.2 What we should store

| Table / pattern | Purpose |
|-----------------|--------|
| `organisations.companies_house_id` | Already; ensure indexed and normalised (8 digits). |
| `ch_company_snapshots` or raw JSON | Optional: cache profile JSON per fetch (provenance). |
| `ch_officer_stints` (or generic `external_role` rows) | Officer name, company number, role, dates, `raw_payload_id`. |
| Edges | e.g. `organisation` —`officer_of` / `psc_of`→ inferred **person** or **anonymous officer node** until matched. |

### 3.3 Linking people ↔ CH officers

Names are **not unique**. Pipeline:

1. For each **person** (MP/councillor) with a declared interest naming company **X**, resolve X to **company number** (search API or manual map).
2. Fetch **officers** for that company.
3. **Fuzzy match** officer name to person name (normalise: initials, “Mrs”, order of names).
4. Create **candidate** relationship with `confidence_band: low/medium`, `review_status: auto_ingested` or `unreviewed`; surface in **review queue** for confirmation.
5. On confirm → `human_checked`, optional **hard link** `person_id` ↔ `ch_officer_id`.

Same for **PSC** when the PSC is a natural person (name + partial DOB month/year in API).

### 3.4 Linking interests (register) ↔ CH

- Register text: “Director of Acme Ltd” → parse company name → CH search → store **organisation** + **interest record** + optional **CH officer** edge if person matches.

---

## 4. Local council data model (minimal v1)

Add to Drizzle (names indicative):

- `councils` (slug, name, ONS / GSS code if you have it)
- `wards` (council_id, name, slug)
- `council_memberships` (person_id, council_id, ward_id?, party, from_date, to_date)
- `committees` + `committee_memberships`
- `planning_applications` (reference, council_id, applicant text, org_id nullable, status, dates)
- `local_records` **or** extend `records` with `scope`, `council_id`, `record_type` enum extended for `local_register_entry`, `planning_link`, etc.

**Link national → local:**  
- `person_id` on councillor row same as MP when merged.  
- `organisation_id` on planning applicant when matched to national org.

---

## 5. Routes (same app)

| Area | Example routes |
|------|----------------|
| National (current) | `/`, `/person/:slug`, `/organisation/:slug`, … |
| Local | `/local`, `/local/council/:slug`, `/local/councillor/:slug`, `/local/planning/:id` |
| Cross | From MP profile: “Also active locally” → councillor profile; from org: national donations + local planning + CH officers |

---

## 6. Build order (milestones)

1. **Schema** — councils, wards, memberships, planning stub; extend `people` / `records` or parallel tables; CH cache tables.
2. **CH ingestion job** — by company number: profile + officers + PSCs; write raw rows + optional org update.
3. **Matching service** — name fuzzy match → candidate edges + review queue.
4. **API** — `/api/local/...` council, councillor, planning; `/api/organisations/:id/ch-officers` (backed by CH data).
5. **UI** — local shell + council/councillor pages; org page tab “Companies House (imported)”; graph filter “national | local | all”.
6. **Person merge UX** — admin/researcher flow to confirm same person.

---

## 7. Risks and mitigations

| Risk | Mitigation |
|------|------------|
| Wrong person–officer match | Never show as fact until reviewed; show “possible match” + CH filing date. |
| CH rate limits | Queue + backoff; cache snapshots. |
| Councillor ≠ MP name collision | Disambiguate by geography + party + date ranges. |
| Planning applicant string ≠ legal entity | Keep applicant text + optional org link when confident. |

---

## 8. Next step in repo

1. Add Drizzle migrations for **councils / wards / memberships** + **CH snapshot/officer** tables.  
2. Script: `pnpm --filter @workspace/scripts import:companies-house --company 12345678` (read-only import).  
3. Wire **one** end-to-end path: org with `companies_house_id` → show officers on organisation profile with “link to person” as future CTA.

This document should stay the **source of truth** for scope; implementation tickets can reference sections here.
