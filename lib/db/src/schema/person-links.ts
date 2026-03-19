import { pgTable, serial, text, timestamp, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { confidenceBandEnum, personLinkReviewStatusEnum } from "./enums";
import { people } from "./people";
import { sources } from "./sources";

export const personLinkSuggestions = pgTable("person_link_suggestions", {
  id: serial("id").primaryKey(),
  personIdA: integer("person_id_a")
    .references(() => people.id)
    .notNull(),
  personIdB: integer("person_id_b")
    .references(() => people.id)
    .notNull(),
  reason: text("reason").notNull(),
  confidenceBand: confidenceBandEnum("confidence_band").default("medium").notNull(),
  reviewStatus: personLinkReviewStatusEnum("review_status").default("unreviewed").notNull(),
  sourceId: integer("source_id").references(() => sources.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertPersonLinkSuggestionSchema = createInsertSchema(personLinkSuggestions).omit({
  id: true,
  createdAt: true,
});
export type InsertPersonLinkSuggestion = z.infer<typeof insertPersonLinkSuggestionSchema>;
export type PersonLinkSuggestion = typeof personLinkSuggestions.$inferSelect;
