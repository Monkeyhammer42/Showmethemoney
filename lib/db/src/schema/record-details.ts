import { pgTable, serial, text, timestamp, integer, numeric } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { records } from "./records";

export const donationDetails = pgTable("donation_details", {
  id: serial("id").primaryKey(),
  recordId: integer("record_id").references(() => records.id).notNull(),
  donorName: text("donor_name").notNull(),
  donorType: text("donor_type"),
  amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
  receivedDate: timestamp("received_date"),
  acceptedDate: timestamp("accepted_date"),
});

export const insertDonationDetailSchema = createInsertSchema(donationDetails).omit({ id: true });
export type InsertDonationDetail = z.infer<typeof insertDonationDetailSchema>;
export type DonationDetail = typeof donationDetails.$inferSelect;

export const interestDetails = pgTable("interest_details", {
  id: serial("id").primaryKey(),
  recordId: integer("record_id").references(() => records.id).notNull(),
  interestType: text("interest_type").notNull(),
  description: text("description"),
  registeredDate: timestamp("registered_date"),
});

export const insertInterestDetailSchema = createInsertSchema(interestDetails).omit({ id: true });
export type InsertInterestDetail = z.infer<typeof insertInterestDetailSchema>;
export type InterestDetail = typeof interestDetails.$inferSelect;

export const travelDetails = pgTable("travel_details", {
  id: serial("id").primaryKey(),
  recordId: integer("record_id").references(() => records.id).notNull(),
  destination: text("destination").notNull(),
  purpose: text("purpose"),
  cost: numeric("cost", { precision: 14, scale: 2 }),
  sponsor: text("sponsor"),
  travelDates: text("travel_dates"),
});

export const insertTravelDetailSchema = createInsertSchema(travelDetails).omit({ id: true });
export type InsertTravelDetail = z.infer<typeof insertTravelDetailSchema>;
export type TravelDetail = typeof travelDetails.$inferSelect;

export const appgOfficerDetails = pgTable("appg_officer_details", {
  id: serial("id").primaryKey(),
  recordId: integer("record_id").references(() => records.id).notNull(),
  role: text("role").notNull(),
  appointedDate: timestamp("appointed_date"),
});

export const insertAppgOfficerDetailSchema = createInsertSchema(appgOfficerDetails).omit({ id: true });
export type InsertAppgOfficerDetail = z.infer<typeof insertAppgOfficerDetailSchema>;
export type AppgOfficerDetail = typeof appgOfficerDetails.$inferSelect;

export const appgSupportDetails = pgTable("appg_support_details", {
  id: serial("id").primaryKey(),
  recordId: integer("record_id").references(() => records.id).notNull(),
  supportType: text("support_type").notNull(),
  value: numeric("value", { precision: 14, scale: 2 }),
  provider: text("provider"),
});

export const insertAppgSupportDetailSchema = createInsertSchema(appgSupportDetails).omit({ id: true });
export type InsertAppgSupportDetail = z.infer<typeof insertAppgSupportDetailSchema>;
export type AppgSupportDetail = typeof appgSupportDetails.$inferSelect;
