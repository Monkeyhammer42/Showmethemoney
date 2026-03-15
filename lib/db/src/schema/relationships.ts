import { pgTable, serial, text, integer, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { relationTypeEnum, directnessEnum, confidenceBandEnum, reviewStatusEnum, entityTypeEnum } from "./enums";
import { sources } from "./sources";
import { records } from "./records";

export const relationships = pgTable("relationships", {
  id: serial("id").primaryKey(),
  relationType: relationTypeEnum("relation_type").notNull(),
  sourceEntityId: integer("source_entity_id").notNull(),
  sourceEntityType: entityTypeEnum("source_entity_type").notNull(),
  targetEntityId: integer("target_entity_id").notNull(),
  targetEntityType: entityTypeEnum("target_entity_type").notNull(),
  recordId: integer("record_id").references(() => records.id),
  sourceId: integer("source_id").references(() => sources.id).notNull(),
  directness: directnessEnum("directness").default("direct").notNull(),
  confidenceBand: confidenceBandEnum("confidence_band").default("medium").notNull(),
  reviewStatus: reviewStatusEnum("review_status").default("unreviewed").notNull(),
  label: text("label"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertRelationshipSchema = createInsertSchema(relationships).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertRelationship = z.infer<typeof insertRelationshipSchema>;
export type Relationship = typeof relationships.$inferSelect;
