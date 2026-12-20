import { pgTable, serial, text, timestamp, integer, jsonb, uniqueIndex, index } from "drizzle-orm/pg-core";

/**
 * Organisation pages folded into another page because they are the same body.
 *
 * Nothing is deleted: the folded-in page's row stays, and `moved` lists every row that was
 * pointed at the kept page, so the combine can be undone exactly.
 *
 * basis:
 * - "companies_house": both pages carry the same Companies House number (verified).
 * - "same_name": the names match exactly once case, "The", Ltd/Limited/PLC/LLP and punctuation
 *   are ignored, and at least one page is a body the Electoral Commission lists as an organisation
 *   (never an individual). This is INFERRED and is shown as such.
 * - "name_variant": the duplicate checker found the names differ only in spacing or punctuation, or
 *   one name is the company's registered name at Companies House. INFERRED; reasons are stored.
 */
export const organisationCombines = pgTable(
  "organisation_combines",
  {
    id: serial("id").primaryKey(),
    mergedId: integer("merged_id").notNull(),
    keptId: integer("kept_id").notNull(),
    basis: text("basis").notNull(),
    nameKey: text("name_key"),
    /** e.g. { "records.organisation_id": [1,2], "entity_identities": [5] } */
    moved: jsonb("moved").notNull(),
    /** Plain-English reasons from the duplicate checker (basis "name_variant"); empty for the older rules. */
    reasons: jsonb("reasons"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    undoneAt: timestamp("undone_at"),
    undoneBy: text("undone_by"),
  },
  (t) => [index("org_combines_merged_idx").on(t.mergedId), index("org_combines_kept_idx").on(t.keptId)],
);

/** Pairs an admin has marked as different bodies: never combined again. Always orgIdLow < orgIdHigh. */
export const organisationCombineBlocks = pgTable(
  "organisation_combine_blocks",
  {
    id: serial("id").primaryKey(),
    orgIdLow: integer("org_id_low").notNull(),
    orgIdHigh: integer("org_id_high").notNull(),
    note: text("note"),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("org_combine_block_uq").on(t.orgIdLow, t.orgIdHigh)],
);

export type OrganisationCombine = typeof organisationCombines.$inferSelect;
