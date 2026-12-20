import { pgTable, serial, text, timestamp, integer, jsonb, index, uniqueIndex } from "drizzle-orm/pg-core";

/**
 * Person pages folded into another page because the duplicate checker found they are the same
 * person (see ingestion/duplicateChecker.ts). Nothing is deleted: the folded-in page's row stays,
 * and `moved` lists every row pointed at the kept page, so the combine can be undone exactly.
 *
 * strength: "verified" (an official number shared by both pages) or "inferred" (official records
 * agree on name, office, party and dates, but no single number joins them). Shown as such.
 */
export const personCombines = pgTable(
  "person_combines",
  {
    id: serial("id").primaryKey(),
    mergedId: integer("merged_id").notNull(),
    keptId: integer("kept_id").notNull(),
    strength: text("strength").notNull(),
    /** Plain-English reasons, one per line, as shown on the page. */
    reasons: jsonb("reasons").notNull(),
    moved: jsonb("moved").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    undoneAt: timestamp("undone_at"),
    undoneBy: text("undone_by"),
  },
  (t) => [index("person_combines_merged_idx").on(t.mergedId), index("person_combines_kept_idx").on(t.keptId)],
);

/**
 * Every pair of pages the duplicate checker looked at, and what it decided.
 * decision: "same" (combined), "different" (kept apart: official records show two people or bodies),
 * "unsure" (kept apart: the records do not settle it). Always entityIdLow < entityIdHigh.
 */
export const duplicateChecks = pgTable(
  "duplicate_checks",
  {
    id: serial("id").primaryKey(),
    entityType: text("entity_type").notNull(),
    entityIdLow: integer("entity_id_low").notNull(),
    entityIdHigh: integer("entity_id_high").notNull(),
    nameLow: text("name_low").notNull(),
    nameHigh: text("name_high").notNull(),
    decision: text("decision").notNull(),
    strength: text("strength"),
    reasons: jsonb("reasons").notNull(),
    checkedAt: timestamp("checked_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("duplicate_checks_pair_uq").on(t.entityType, t.entityIdLow, t.entityIdHigh), index("duplicate_checks_decision_idx").on(t.decision)],
);

export type PersonCombine = typeof personCombines.$inferSelect;
export type DuplicateCheck = typeof duplicateChecks.$inferSelect;
