import {
  pgTable,
  serial,
  text,
  timestamp,
  integer,
  date,
  jsonb,
  numeric,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { ingestionStatusEnum, reviewStatusEnum } from "./enums";
import { people } from "./people";
import { organisations } from "./organisations";
import { sources } from "./sources";

export const chImportRuns = pgTable("ch_import_runs", {
  id: serial("id").primaryKey(),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
  status: ingestionStatusEnum("status").notNull().default("pending"),
  errorMessage: text("error_message"),
  triggeredBy: text("triggered_by"),
});

export const chCompanyCache = pgTable("ch_company_cache", {
  id: serial("id").primaryKey(),
  companyNumber: text("company_number").notNull().unique(),
  profileJson: jsonb("profile_json").notNull(),
  officersJson: jsonb("officers_json"),
  pscsJson: jsonb("pscs_json"),
  fetchedAt: timestamp("fetched_at").defaultNow().notNull(),
  chEtag: text("ch_etag"),
});

export const chOfficers = pgTable(
  "ch_officers",
  {
    id: serial("id").primaryKey(),
    companyNumber: text("company_number").notNull(),
    chOfficerId: text("ch_officer_id").notNull(),
    name: text("name").notNull(),
    officerRole: text("officer_role").notNull(),
    appointedOn: date("appointed_on"),
    resignedOn: date("resigned_on"),
    rawFragment: jsonb("raw_fragment"),
    fetchedAt: timestamp("fetched_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("ch_officers_company_officer").on(t.companyNumber, t.chOfficerId)]
);

export const chPscIndividuals = pgTable(
  "ch_psc_individuals",
  {
    id: serial("id").primaryKey(),
    companyNumber: text("company_number").notNull(),
    chPscId: text("ch_psc_id").notNull(),
    name: text("name").notNull(),
    notifiedOn: date("notified_on"),
    ceasedOn: date("ceased_on"),
    dobMonth: integer("dob_month"),
    dobYear: integer("dob_year"),
    raw: jsonb("raw"),
    fetchedAt: timestamp("fetched_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("ch_psc_company_id").on(t.companyNumber, t.chPscId)]
);

export const chPersonMatches = pgTable("ch_person_matches", {
  id: serial("id").primaryKey(),
  chOfficerId: integer("ch_officer_id").references(() => chOfficers.id),
  chPscIndividualId: integer("ch_psc_individual_id").references(() => chPscIndividuals.id),
  personId: integer("person_id").references(() => people.id),
  organisationId: integer("organisation_id").references(() => organisations.id),
  matchScore: numeric("match_score", { precision: 6, scale: 4 }),
  matchMethod: text("match_method").notNull(),
  reviewStatus: reviewStatusEnum("review_status").default("unreviewed").notNull(),
  sourceId: integer("source_id").references(() => sources.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertChImportRunSchema = createInsertSchema(chImportRuns).omit({ id: true });
export type InsertChImportRun = z.infer<typeof insertChImportRunSchema>;
export type ChImportRun = typeof chImportRuns.$inferSelect;

export const insertChCompanyCacheSchema = createInsertSchema(chCompanyCache).omit({
  id: true,
  fetchedAt: true,
});
export type InsertChCompanyCache = z.infer<typeof insertChCompanyCacheSchema>;
export type ChCompanyCache = typeof chCompanyCache.$inferSelect;

export const insertChOfficerSchema = createInsertSchema(chOfficers).omit({
  id: true,
  fetchedAt: true,
});
export type InsertChOfficer = z.infer<typeof insertChOfficerSchema>;
export type ChOfficer = typeof chOfficers.$inferSelect;

export const insertChPscIndividualSchema = createInsertSchema(chPscIndividuals).omit({
  id: true,
  fetchedAt: true,
});
export type InsertChPscIndividual = z.infer<typeof insertChPscIndividualSchema>;
export type ChPscIndividual = typeof chPscIndividuals.$inferSelect;

export const insertChPersonMatchSchema = createInsertSchema(chPersonMatches).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertChPersonMatch = z.infer<typeof insertChPersonMatchSchema>;
export type ChPersonMatch = typeof chPersonMatches.$inferSelect;
