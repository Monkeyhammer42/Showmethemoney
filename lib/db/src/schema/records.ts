import {
  pgTable,
  serial,
  text,
  timestamp,
  integer,
  numeric,
  boolean,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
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
  /** Stable business key for idempotent re-imports (RMFI interest id, APPG hash, optional EC mirror). */
  externalId: text("external_id"),
  externalIdType: text("external_id_type"),
  /** Last time this row was matched during a successful ingest (full-scan or incremental). */
  lastSeenAt: timestamp("last_seen_at"),
  /** False when the row has not been seen in recent full scans (optional inactive job). */
  isActive: boolean("is_active").default(true).notNull(),
  /** Parser / contract version (e.g. appg_v1). */
  parseVersion: text("parse_version"),
  /** Optional 0–1 confidence from structured extraction (e.g. APPG regex quality). */
  parseConfidence: numeric("parse_confidence", { precision: 6, scale: 5 }),
  /** Admin-only marker for follow-up (not shown on public pages). */
  adminFlagged: boolean("admin_flagged").default(false).notNull(),
  personId: integer("person_id"),
  organisationId: integer("organisation_id"),
  /**
   * For donations: the receiving organisation (e.g. a political party) when the recipient is not
   * an individual. `organisationId` stays the donor organisation (if any).
   */
  recipientOrganisationId: integer("recipient_organisation_id"),
  appgId: integer("appg_id"),
  councilId: integer("council_id").references(() => councils.id),
  planningApplicationId: integer("planning_application_id").references(() => planningApplications.id),
  committeeId: integer("committee_id").references(() => committees.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("records_source_external_uq")
    .on(t.sourceId, t.externalIdType, t.externalId)
    .where(sql`external_id is not null and external_id_type is not null`),
  // Looking up a page's records (profiles, connections, combining pages) without reading the whole table.
  index("records_person_idx").on(t.personId),
  index("records_organisation_idx").on(t.organisationId),
  index("records_recipient_org_idx").on(t.recipientOrganisationId),
]);

export const insertRecordSchema = createInsertSchema(records).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertRecord = z.infer<typeof insertRecordSchema>;
export type Record = typeof records.$inferSelect;
