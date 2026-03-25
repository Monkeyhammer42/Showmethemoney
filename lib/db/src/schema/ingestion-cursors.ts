import { pgTable, serial, text, timestamp, integer, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { sources } from "./sources";

/** Per-source opaque cursor for incremental APIs (offset, date watermark, etc.). */
export const ingestionCursors = pgTable(
  "ingestion_cursors",
  {
    id: serial("id").primaryKey(),
    sourceId: integer("source_id")
      .references(() => sources.id, { onDelete: "cascade" })
      .notNull(),
    cursorKey: text("cursor_key").notNull(),
    cursorValue: text("cursor_value").notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("ingestion_cursors_source_key_uq").on(t.sourceId, t.cursorKey)],
);

export const insertIngestionCursorSchema = createInsertSchema(ingestionCursors).omit({
  id: true,
  updatedAt: true,
});
export type InsertIngestionCursor = z.infer<typeof insertIngestionCursorSchema>;
export type IngestionCursor = typeof ingestionCursors.$inferSelect;
