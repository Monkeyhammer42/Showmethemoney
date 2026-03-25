import { pgTable, serial, text, timestamp, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { ingestionErrorSeverityEnum } from "./enums";
import { sources, sourceRecordsRaw } from "./sources";
import { ingestionRuns } from "./ingestion";

export const ingestionErrors = pgTable("ingestion_errors", {
  id: serial("id").primaryKey(),
  runId: integer("run_id").references(() => ingestionRuns.id, { onDelete: "set null" }),
  sourceId: integer("source_id").references(() => sources.id, { onDelete: "set null" }),
  rawRowId: integer("raw_row_id").references(() => sourceRecordsRaw.id, { onDelete: "set null" }),
  recordReference: text("record_reference"),
  errorType: text("error_type").notNull(),
  severity: ingestionErrorSeverityEnum("severity").default("error").notNull(),
  message: text("message"),
  payloadSnapshot: text("payload_snapshot"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertIngestionErrorSchema = createInsertSchema(ingestionErrors).omit({
  id: true,
  createdAt: true,
});
export type InsertIngestionError = z.infer<typeof insertIngestionErrorSchema>;
export type IngestionError = typeof ingestionErrors.$inferSelect;
