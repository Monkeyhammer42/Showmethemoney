import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Where a long import got to when it stopped for time, so the next run carries on from there
 * instead of starting again. One row per import; the row is removed when the import finishes.
 */
export const importProgress = pgTable("import_progress", {
  key: text("key").primaryKey(),
  /** The date (YYYY-MM-DD) the import has fully read up to. */
  doneUntil: text("done_until").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
