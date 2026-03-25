import { pgTable, serial, text, timestamp, integer, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { records } from "./records";

/** Append-only snapshot of a `records` row before an update (audit trail). */
export const recordsHistory = pgTable("records_history", {
  id: serial("id").primaryKey(),
  recordId: integer("record_id")
    .references(() => records.id, { onDelete: "cascade" })
    .notNull(),
  snapshot: jsonb("snapshot").notNull().$type<Record<string, unknown>>(),
  changeReason: text("change_reason"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertRecordsHistorySchema = createInsertSchema(recordsHistory).omit({
  id: true,
  createdAt: true,
});
export type InsertRecordsHistory = z.infer<typeof insertRecordsHistorySchema>;
export type RecordsHistory = typeof recordsHistory.$inferSelect;
