import {
  pgTable,
  serial,
  text,
  timestamp,
  integer,
  date,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { people } from "./people";
import { organisations } from "./organisations";
import { sources } from "./sources";

export const councils = pgTable("councils", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  country: text("country").notNull(),
  gssCode: text("gss_code"),
  tier: text("tier"),
  websiteUrl: text("website_url"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const wards = pgTable(
  "wards",
  {
    id: serial("id").primaryKey(),
    councilId: integer("council_id")
      .references(() => councils.id)
      .notNull(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    gssCode: text("gss_code"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("wards_council_id_slug").on(t.councilId, t.slug)]
);

export const committees = pgTable(
  "committees",
  {
    id: serial("id").primaryKey(),
    councilId: integer("council_id")
      .references(() => councils.id)
      .notNull(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    committeeType: text("committee_type"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("committees_council_id_slug").on(t.councilId, t.slug)]
);

export const councilMemberships = pgTable("council_memberships", {
  id: serial("id").primaryKey(),
  personId: integer("person_id")
    .references(() => people.id)
    .notNull(),
  councilId: integer("council_id")
    .references(() => councils.id)
    .notNull(),
  wardId: integer("ward_id").references(() => wards.id),
  role: text("role").notNull(),
  party: text("party"),
  validFrom: date("valid_from"),
  validTo: date("valid_to"),
  sourceId: integer("source_id")
    .references(() => sources.id)
    .notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const committeeMemberships = pgTable("committee_memberships", {
  id: serial("id").primaryKey(),
  committeeId: integer("committee_id")
    .references(() => committees.id)
    .notNull(),
  personId: integer("person_id")
    .references(() => people.id)
    .notNull(),
  role: text("role"),
  validFrom: date("valid_from"),
  validTo: date("valid_to"),
  sourceId: integer("source_id")
    .references(() => sources.id)
    .notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const planningApplications = pgTable(
  "planning_applications",
  {
    id: serial("id").primaryKey(),
    councilId: integer("council_id")
      .references(() => councils.id)
      .notNull(),
    reference: text("reference").notNull(),
    title: text("title"),
    addressText: text("address_text"),
    applicantRaw: text("applicant_raw").notNull(),
    organisationId: integer("organisation_id").references(() => organisations.id),
    status: text("status"),
    decidedAt: date("decided_at"),
    sourceUrl: text("source_url"),
    sourceId: integer("source_id")
      .references(() => sources.id)
      .notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("planning_council_id_reference").on(t.councilId, t.reference)]
);

export const insertCouncilSchema = createInsertSchema(councils).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertCouncil = z.infer<typeof insertCouncilSchema>;
export type Council = typeof councils.$inferSelect;

export const insertWardSchema = createInsertSchema(wards).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertWard = z.infer<typeof insertWardSchema>;
export type Ward = typeof wards.$inferSelect;

export const insertCommitteeSchema = createInsertSchema(committees).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertCommittee = z.infer<typeof insertCommitteeSchema>;
export type Committee = typeof committees.$inferSelect;

export const insertCouncilMembershipSchema = createInsertSchema(councilMemberships).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertCouncilMembership = z.infer<typeof insertCouncilMembershipSchema>;
export type CouncilMembership = typeof councilMemberships.$inferSelect;

export const insertCommitteeMembershipSchema = createInsertSchema(committeeMemberships).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertCommitteeMembership = z.infer<typeof insertCommitteeMembershipSchema>;
export type CommitteeMembership = typeof committeeMemberships.$inferSelect;

export const insertPlanningApplicationSchema = createInsertSchema(planningApplications).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertPlanningApplication = z.infer<typeof insertPlanningApplicationSchema>;
export type PlanningApplication = typeof planningApplications.$inferSelect;
