import { pgTable, serial, text, timestamp, integer, jsonb, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { records } from "./records";
import { sources } from "./sources";

/**
 * Derived timeline rows from canonical `records` (user-facing “what happened” without replacing evidence).
 */
export const events = pgTable(
  "events",
  {
    id: serial("id").primaryKey(),
    recordId: integer("record_id")
      .references(() => records.id, { onDelete: "cascade" })
      .notNull(),
    sourceId: integer("source_id").references(() => sources.id, { onDelete: "set null" }),
    eventType: text("event_type").notNull(),
    occurredAt: timestamp("occurred_at"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("events_record_event_type_uq").on(t.recordId, t.eventType)],
);

export const insertEventSchema = createInsertSchema(events).omit({ id: true, createdAt: true });
export type InsertEvent = z.infer<typeof insertEventSchema>;
export type Event = typeof events.$inferSelect;
