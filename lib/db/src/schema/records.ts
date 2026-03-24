import { pgTable, serial, text, timestamp, integer, numeric, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { recordTypeEnum, reviewStatusEnum, directnessEnum, confidenceBandEnum } from "./enums";
import { sources } from "./sources";
import { councils, planningApplications, committees } from "./local-government";

export const records = pgTable("records", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  summary: text("summary"),
  recordType: recordTypeEnum("record_type").notNull(),
  date: timestamp("date"),
  amount: numeric("amount", { precision: 14, scale: 2 }),
  reviewStatus: reviewStatusEnum("review_status").default("unreviewed").notNull(),
  reviewNote: text("review_note"),
  disclosureNote: text("disclosure_note"),
  directness: directnessEnum("directness").default("direct").notNull(),
  confidenceBand: confidenceBandEnum("confidence_band").default("medium").notNull(),
  sourceId: integer("source_id").references(() => sources.id).notNull(),
  rawSourceRowId: integer("raw_source_row_id"),
  /** Electoral Commission (or other register) stable reference — used for duplicate detection. */
  ecRef: text("ec_ref"),
  /** Admin-only marker for follow-up (not shown on public pages). */
  adminFlagged: boolean("admin_flagged").default(false).notNull(),
  personId: integer("person_id"),
  organisationId: integer("organisation_id"),
  appgId: integer("appg_id"),
  councilId: integer("council_id").references(() => councils.id),
  planningApplicationId: integer("planning_application_id").references(() => planningApplications.id),
  committeeId: integer("committee_id").references(() => committees.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertRecordSchema = createInsertSchema(records).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertRecord = z.infer<typeof insertRecordSchema>;
export type Record = typeof records.$inferSelect;
