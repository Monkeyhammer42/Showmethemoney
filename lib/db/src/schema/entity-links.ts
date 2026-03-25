import { pgTable, serial, text, integer, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { entityTypeEnum, entityLinkTypeEnum, confidenceBandEnum, reviewStatusEnum } from "./enums";
import { records } from "./records";
import { sources } from "./sources";

/** Cross-source edges between entities (evidence-backed). */
export const entityLinks = pgTable("entity_links", {
  id: serial("id").primaryKey(),
  fromEntityType: entityTypeEnum("from_entity_type").notNull(),
  fromEntityId: integer("from_entity_id").notNull(),
  toEntityType: entityTypeEnum("to_entity_type").notNull(),
  toEntityId: integer("to_entity_id").notNull(),
  linkType: entityLinkTypeEnum("link_type").notNull(),
  confidenceBand: confidenceBandEnum("confidence_band").default("medium").notNull(),
  reviewStatus: reviewStatusEnum("review_status").default("auto_ingested").notNull(),
  sourceRecordId: integer("source_record_id").references(() => records.id, { onDelete: "set null" }),
  sourceId: integer("source_id").references(() => sources.id, { onDelete: "set null" }),
  label: text("label"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertEntityLinkSchema = createInsertSchema(entityLinks).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertEntityLink = z.infer<typeof insertEntityLinkSchema>;
export type EntityLink = typeof entityLinks.$inferSelect;
