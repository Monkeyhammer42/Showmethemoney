# UX plan: influence data, connection trees & visual learning

**Goal:** Help users *understand* relationships (who, how, how strong, why we believe it)—not just see raw links. This plan targets **graph exploration**, **person/org “connection trees”**, **provenance**, and **overall aesthetics**, including future **national ↔ local ↔ Companies House** scope.

---

## 1. What “good” looks like (learning outcomes)

| User question | Visual answer (target) |
|---------------|-------------------------|
| *How are A and B connected?* | One or more **readable paths** with **typed links** (donation vs interest vs officer vs council). |
| *How sure is this?* | **Confidence / review** visible on every edge; “declared” vs “inferred” vs “possible match” never mixed without labeling. |
| *Where did this come from?* | **One tap** to source + record; no dead-end badges. |
| *What matters most?* | **Amount, recency, multiplicity** encoded so the eye finds strong ties first. |
| *National vs local?* | **Scope** (Westminster / council / CH) is a **visual layer**, not buried in copy. |

---

## 2. Current gaps (baseline)

- **Graph path UI:** Linear list + `person:123` inputs—high friction, weak **spatial** memory of the path.
- **Influence tree:** Single-level hub-and-spoke; no **second hop**, no **comparison** between branches, limited **relation semantics** on the connector itself.
- **Relation types:** Technical strings (`officer_of`) vs **human labels**; inconsistent with color/shape system.
- **Density:** Person profile stacks timeline + patterns + tree + analytics—**cognitive load** without a clear “start here” story.
- **Local / CH:** Not yet surfaced on profile/graph; when they land, they need **shared visual grammar** with national edges.

---

## 3. Design principles

1. **Evidence before inference** — Declared register/EC rows look “solid”; fuzzy CH/person links look “provisional” (dashed line, muted node border, explicit copy).
2. **Same entity, one visual language** — Person = circle/avatar stack; org = rounded rect; APPG = diamond or distinct shape; **council** = shield/badge; **planning** = pin/document—reuse everywhere (graph, tree, search).
3. **Progressive disclosure** — Overview path (3–5 nodes) → expand step → full record + PDF link.
4. **Accessible by default** — Color never the only signal; edge patterns + labels; WCAG AA contrast on graph backgrounds.
5. **Mobile-first path reading** — Vertical “story” scroll for a path; graph view optional / simplified on small screens.

---

## 4. Connection trees (person / org profiles)

### 4.1 Structure

- **Tier 1 — “At a glance”:** Single strip: *Top connections this profile* (by evidence weight: donations sum, interest count, shared orgs)—max 5–6, **horizontal scroll** on mobile with snap.
- **Tier 2 — Influence tree v2:**  
  - **Expandable nodes** (click org → show people linked via donation/interest on this profile).  
  - **Edge legend** fixed at bottom of card: line weight = total £ or count; color = relation family (money / role / membership / local).
- **Tier 3 — “Full network”** deep link to Graph Explorer **pre-filled** from this entity.

### 4.2 Visual encoding

| Channel | Use |
|---------|-----|
| **Line weight** | Log-scaled donation total or combined edge strength. |
| **Line style** | Solid = direct declared; dotted = inferred; dashed = pending review. |
| **Node ring** | Confidence band (none / amber / green outline). |
| **Mini spark** | Tiny timeline bar under node (activity in last 3y). |

### 4.3 Local + CH (when data exists)

- **Tabs or scope chips** on tree card: *Westminster | Local council | Companies House*.  
- Same tree component; **filter** children by scope; optional **split view** (national left, local right) for merged person pages.

---

## 5. Graph Explorer overhaul

### 5.1 Entry

- Replace raw `person:1` with **search/autocomplete** (reuse search API): pick “From” and “To” as named entities.  
- **Presets:** “MP → donor org”, “Person → shared intermediary” (shortcut to shared-intermediaries view).

### 5.2 Path display

- **Primary:** **Horizontal or vertical stepper** (nodes as cards, edges as labeled connectors with icon + short label).  
- **Secondary (desktop):** Optional **force-directed or layered DAG** (e.g. ELK / dagre) for multi-hop—avoid hairball; cap nodes, show “+ N more paths”.  
- **Selected edge** opens **drawer** (not only modal): record title, date, amount, source, **open record** CTA.

### 5.3 Shared intermediaries

- Keep table but add **mini parallel coordinates** or **bar rank** for “who connects both sides most”.  
- Row click → **highlight** that org in a small **two-sided tree** (Person A — org — Person B).

### 5.4 Empty / partial states

- Clear copy: *No path within N hops* + suggest increasing depth or **different target type** (org vs person).  
- Distinguish “no data” vs “API error”.

---

## 6. Links, provenance & trust UI

- **Every edge** exposes: relation type (friendly label), directness, confidence, review status, **source name**, **record id**.  
- **Tooltip tier:** (1) label + amount (2) full metadata on focus/hover.  
- **Person link suggestions / CH matches:** Banner or sidebar strip—*“Possible match: …”* with Accept/Reject **only** in admin; public site shows **“Unverified possible link”** with methodology link.  
- **Methodology** short section per view (“How we draw lines”) linked from graph and profile footers.

---

## 7. Aesthetic system (full pass)

### 7.1 Layout & hierarchy

- **Page template:** Sticky subnav on profile (*Overview | Timeline | Connections | Patterns*)—user always knows where they are.  
- **Spacing scale:** Increase vertical rhythm between major blocks; use **section titles** with one-line “why this matters”.

### 7.2 Color semantics (token-level)

- **Money** — single accent (e.g. teal) for donations; do not reuse for interests.  
- **Interests / roles** — second hue (e.g. indigo).  
- **Travel / hospitality** — third.  
- **Local government** — distinct family (e.g. sage/forest) so council edges don’t look like corporate donations.  
- **CH / officers** — slate + “registry” feel.  
- **Muted / provisional** — shared pattern for unreviewed edges.

### 7.3 Typography

- **Numbers** (amounts, counts): tabular figures, slightly larger in path cards.  
- **Relation labels:** small caps or semibold micro-label on edges.  
- **Long org names:** truncate with tooltip; avoid wrapping that breaks graph alignment.

### 7.4 Motion

- Subtle **stagger on path reveal** (150–250ms) so order of hops is learned.  
- Reduce motion preference respected (`prefers-reduced-motion`).

### 7.5 Dark mode

- Graph canvas background ≠ pure black; edge contrast tested for both themes.

---

## 8. Cross-page consistency

- **Search results:** Show **entity type icon** + one-line “connection hint” (e.g. “3 donations from X”).  
- **Record detail:** **Mini subgraph** “entities on this record” (person ↔ org).  
- **Organisation profile:** Mirror person layout—**who donated / who declared interest / CH officers** as parallel trees.

---

## 9. Metrics for success (lightweight)

- Time to answer: *“What links these two?”* (internal testing).  
- Users open **source/record** from graph (click-through rate).  
- Qualitative: *“I understand what is uncertain.”*  
- Accessibility: axe / Lighthouse on graph and profile pages.

---

## 10. Suggested implementation phases

| Phase | Deliverable | Status |
|-------|-------------|--------|
| **U1** | Design tokens: relation→color, edge styles; friendly labels (`lib/influenceTokens.ts`). Influence tree legend + coloured connectors. | **Done** |
| **U2** | Graph Explorer: search pickers, horizontal path stepper, evidence **sheet** + record link; shared intermediaries strength bars. Graph API nodes include **slug** for deep links. | **Done** |
| **U3** | Influence tree v2: expandable second hop, edge weights, scope chips (national only first). |
| **U4** | Profile IA: subnav, “connections at a glance” strip, reduced stacking. |
| **U5** | Shared intermediaries visual rank + two-sided preview. |
| **U6** | Local + CH edges use same grammar when APIs ship. |

---

## 11. Out of scope (for this UX pass)

- Real-time alerts, email.  
- Full 3D or VR graph.  
- Automatic layout of thousands of nodes (keep **focused subgraphs**).

---

**Summary:** Treat **connections as the product**—encode **strength, type, certainty, and scope** in one visual language; make **paths scannable** and **evidence one click away**; **simplify entry** (search, not IDs) and **structure profiles** so trees and timeline reinforce each other instead of competing.
