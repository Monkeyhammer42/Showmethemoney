# Product Overview

## UK Political Influence Tracker

A public-interest transparency tool for exploring UK political influence using verifiable public records.

### Purpose

The tracker aggregates publicly available data about political donations, financial interests, sponsored travel, All-Party Parliamentary Groups (APPGs), and lobbying connections. It presents this information in a structured, searchable format with full source traceability.

### Design Principles

1. **Evidence first** — Every displayed claim maps back to at least one verifiable source
2. **Neutral language** — The system presents facts without implying wrongdoing
3. **Source traceability** — Users can trace any record back to its original source document
4. **Direct vs inferred** — Direct links (from source data) and inferred links (derived computations) are always visually distinct
5. **Auditability over cleverness** — Simple, transparent data flows over opaque algorithms

### What Users Can Explore

- **People** — MPs and other political figures, with their associated records
- **Organisations** — Companies, charities, and other entities involved in political activity
- **APPGs** — All-Party Parliamentary Groups and their support structures
- **Records** — Canonical records of donations, interests, travel, and APPG activities
- **Sources** — Original data sources with excerpts and review status
- **Relationships** — Connections between entities, clearly labelled as direct or inferred

### Data Model

The system uses a three-layer transparency model:

1. **Raw source layer** — Original data as retrieved from public registries
2. **Canonical record layer** — Standardised records derived from raw data
3. **Derived relationship layer** — Connections inferred between entities

### Review Statuses

Every record carries a review status:

- `unreviewed` — Not yet checked
- `auto_ingested` — Automatically imported from a trusted source
- `human_checked` — Verified by a human reviewer
- `disputed` — Accuracy has been challenged
- `corrected` — Updated after a dispute or error was identified
