import { pgTable, serial, text, timestamp, integer } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { issueReportSubjectTypeEnum, issueReportStatusEnum, issueReportSourceEnum } from "./enums";

export const issueReports = pgTable("issue_reports", {
  id: serial("id").primaryKey(),
  subjectType: issueReportSubjectTypeEnum("subject_type").notNull(),
  subjectId: integer("subject_id"),
  pageUrl: text("page_url").notNull(),
  message: text("message").notNull(),
  contactEmail: text("contact_email"),
  status: issueReportStatusEnum("status").default("open").notNull(),
  adminNotes: text("admin_notes"),
  source: issueReportSourceEnum("source").default("user").notNull(),
  /** Honeypot: should stay empty for real submissions */
  website: text("website"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertIssueReportSchema = createInsertSchema(issueReports).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertIssueReport = z.infer<typeof insertIssueReportSchema>;
export type IssueReport = typeof issueReports.$inferSelect;
