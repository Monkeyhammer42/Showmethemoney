import { pgTable, serial, text, timestamp, integer, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { entityTypeEnum, confidenceBandEnum, personLinkReviewStatusEnum } from "./enums";
import { sources } from "./sources";

/**
 * Possible duplicate people / organisations found during import.
 *
 * Importers NEVER merge two entities because their names match. When a new entity
 * is created with the same normalised name as an existing one, a row is written here
 * so an admin can decide (merge / keep separate). Always store entityIdLow < entityIdHigh.
 */
export const entityDuplicateSuggestions = pgTable(
  "entity_duplicate_suggestions",
  {
    id: serial("id").primaryKey(),
    entityType: entityTypeEnum("entity_type").notNull(),
    entityIdLow: integer("entity_id_low").notNull(),
    entityIdHigh: integer("entity_id_high").notNull(),
    reason: text("reason").notNull(),
    confidenceBand: confidenceBandEnum("confidence_band").default("low").notNull(),
    /** unreviewed → accepted (merged) / rejected (confirmed different). */
    reviewStatus: personLinkReviewStatusEnum("review_status").default("unreviewed").notNull(),
    sourceId: integer("source_id").references(() => sources.id, { onDelete: "set null" }),
    reviewedBy: text("reviewed_by"),
    reviewedAt: timestamp("reviewed_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("entity_dup_suggestion_uq").on(t.entityType, t.entityIdLow, t.entityIdHigh)],
);

export const insertEntityDuplicateSuggestionSchema = createInsertSchema(entityDuplicateSuggestions).omit({
  id: true,
  createdAt: true,
});
export type InsertEntityDuplicateSuggestion = z.infer<typeof insertEntityDuplicateSuggestionSchema>;
export type EntityDuplicateSuggestion = typeof entityDuplicateSuggestions.$inferSelect;
