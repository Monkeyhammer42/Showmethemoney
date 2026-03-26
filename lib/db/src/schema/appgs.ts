import { pgTable, serial, text, timestamp, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const appgs = pgTable("appgs", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  purpose: text("purpose"),
  category: text("category"),
  adminFlagged: boolean("admin_flagged").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertAppgSchema = createInsertSchema(appgs).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertAppg = z.infer<typeof insertAppgSchema>;
export type Appg = typeof appgs.$inferSelect;
