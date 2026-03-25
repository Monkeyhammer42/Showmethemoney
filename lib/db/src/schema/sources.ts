import { pgTable, serial, text, timestamp, integer, numeric } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { sourceTypeEnum, reviewStatusEnum, trustLevelEnum } from "./enums";

export const sources = pgTable("sources", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  sourceType: sourceTypeEnum("source_type").notNull(),
  url: text("url"),
  retrievedAt: timestamp("retrieved_at"),
  excerpt: text("excerpt"),
  reviewStatus: reviewStatusEnum("review_status").default("unreviewed").notNull(),
  /** Editorial / provenance hint for data freshness UI. */
  trustLevel: trustLevelEnum("trust_level").default("medium").notNull(),
  /** Human-readable cadence (e.g. daily, weekly). */
  updateFrequency: text("update_frequency"),
  lastSuccessAt: timestamp("last_success_at"),
  /** Rolling error ratio from recent ingestion runs (0–1). */
  failureRate: numeric("failure_rate", { precision: 6, scale: 5 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertSourceSchema = createInsertSchema(sources).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertSource = z.infer<typeof insertSourceSchema>;
export type Source = typeof sources.$inferSelect;

export const sourceDocuments = pgTable("source_documents", {
  id: serial("id").primaryKey(),
  sourceId: integer("source_id").references(() => sources.id).notNull(),
  filename: text("filename"),
  mimeType: text("mime_type"),
  storageUrl: text("storage_url"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertSourceDocumentSchema = createInsertSchema(sourceDocuments).omit({ id: true, createdAt: true });
export type InsertSourceDocument = z.infer<typeof insertSourceDocumentSchema>;
export type SourceDocument = typeof sourceDocuments.$inferSelect;

export const sourceRecordsRaw = pgTable("source_records_raw", {
  id: serial("id").primaryKey(),
  sourceId: integer("source_id").references(() => sources.id).notNull(),
  rawData: text("raw_data"),
  rowIndex: integer("row_index"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertSourceRecordRawSchema = createInsertSchema(sourceRecordsRaw).omit({ id: true, createdAt: true });
export type InsertSourceRecordRaw = z.infer<typeof insertSourceRecordRawSchema>;
export type SourceRecordRaw = typeof sourceRecordsRaw.$inferSelect;
