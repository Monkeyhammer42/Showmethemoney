import { pgTable, serial, text, timestamp, integer, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

/** Admin-marked pairs that should not be treated as duplicate records (same key, different real-world rows). Always store recordIdLow &lt; recordIdHigh. */
export const recordDuplicatePairDismissals = pgTable(
  "record_duplicate_pair_dismissals",
  {
    id: serial("id").primaryKey(),
    recordIdLow: integer("record_id_low").notNull(),
    recordIdHigh: integer("record_id_high").notNull(),
    note: text("note"),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("record_dup_pair_uq").on(t.recordIdLow, t.recordIdHigh)],
);

export const insertRecordDuplicatePairDismissalSchema = createInsertSchema(recordDuplicatePairDismissals).omit({
  id: true,
  createdAt: true,
});
export type InsertRecordDuplicatePairDismissal = z.infer<typeof insertRecordDuplicatePairDismissalSchema>;
export type RecordDuplicatePairDismissal = typeof recordDuplicatePairDismissals.$inferSelect;
