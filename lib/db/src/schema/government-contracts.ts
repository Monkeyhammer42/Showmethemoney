import { pgTable, serial, text, timestamp, integer, numeric } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { sources } from "./sources";
import { organisations } from "./organisations";

export const governmentContracts = pgTable("government_contracts", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  value: numeric("value", { precision: 14, scale: 2 }),
  organisationId: integer("organisation_id").references(() => organisations.id).notNull(),
  awardingBody: text("awarding_body"),
  awardDate: timestamp("award_date"),
  sourceId: integer("source_id").references(() => sources.id),
  sourceUrl: text("source_url"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertGovernmentContractSchema = createInsertSchema(governmentContracts).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertGovernmentContract = z.infer<typeof insertGovernmentContractSchema>;
export type GovernmentContract = typeof governmentContracts.$inferSelect;
