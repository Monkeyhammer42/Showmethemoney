import { pgTable, serial, text, timestamp, integer, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { sourceTypeEnum, ingestionStatusEnum, watchlistCheckFrequencyEnum } from "./enums";
import { sources, sourceRecordsRaw } from "./sources";

export const sourceWatchlist = pgTable("source_watchlist", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  url: text("url").notNull(),
  sourceType: sourceTypeEnum("source_type").notNull(),
  checkFrequency: watchlistCheckFrequencyEnum("check_frequency").default("daily").notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  lastCheckedAt: timestamp("last_checked_at"),
  lastContentHash: text("last_content_hash"),
  deletedAt: timestamp("deleted_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertSourceWatchlistSchema = createInsertSchema(sourceWatchlist).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertSourceWatchlist = z.infer<typeof insertSourceWatchlistSchema>;
export type SourceWatchlist = typeof sourceWatchlist.$inferSelect;

export const ingestionRuns = pgTable("ingestion_runs", {
  id: serial("id").primaryKey(),
  watchlistId: integer("watchlist_id").references(() => sourceWatchlist.id),
  sourceId: integer("source_id").references(() => sources.id),
  status: ingestionStatusEnum("status").default("pending").notNull(),
  startedAt: timestamp("started_at"),
  completedAt: timestamp("completed_at"),
  recordsCreated: integer("records_created").default(0).notNull(),
  recordsUpdated: integer("records_updated").default(0).notNull(),
  recordsErrored: integer("records_errored").default(0).notNull(),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertIngestionRunSchema = createInsertSchema(ingestionRuns).omit({ id: true, createdAt: true });
export type InsertIngestionRun = z.infer<typeof insertIngestionRunSchema>;
export type IngestionRun = typeof ingestionRuns.$inferSelect;

export const ingestionRunItems = pgTable("ingestion_run_items", {
  id: serial("id").primaryKey(),
  runId: integer("run_id").references(() => ingestionRuns.id).notNull(),
  rawRowId: integer("raw_row_id").references(() => sourceRecordsRaw.id),
  rowIndex: integer("row_index"),
  rawData: text("raw_data"),
  recordId: integer("record_id"),
  status: ingestionStatusEnum("status").default("pending").notNull(),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertIngestionRunItemSchema = createInsertSchema(ingestionRunItems).omit({ id: true, createdAt: true });
export type InsertIngestionRunItem = z.infer<typeof insertIngestionRunItemSchema>;
export type IngestionRunItem = typeof ingestionRunItems.$inferSelect;
