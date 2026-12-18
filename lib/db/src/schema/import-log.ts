import { pgTable, serial, text, timestamp, integer, index } from "drizzle-orm/pg-core";

/**
 * One row per step of the full import (e.g. "electoral-commission"), written by
 * scripts/src/import-full.ts. Powers the public "last updated" notes and the admin Imports page.
 */
export const importLog = pgTable(
  "import_log",
  {
    id: serial("id").primaryKey(),
    step: text("step").notNull(),
    /** running | completed | failed | skipped */
    status: text("status").notNull(),
    startedAt: timestamp("started_at").defaultNow().notNull(),
    finishedAt: timestamp("finished_at"),
    /** Counts of rows in the main tables before and after the step (difference = added). */
    recordsBefore: integer("records_before"),
    recordsAfter: integer("records_after"),
    peopleBefore: integer("people_before"),
    peopleAfter: integer("people_after"),
    organisationsBefore: integer("organisations_before"),
    organisationsAfter: integer("organisations_after"),
    rolesBefore: integer("roles_before"),
    rolesAfter: integer("roles_after"),
    message: text("message"),
    /** Where it ran, e.g. "github-actions" or "local". */
    trigger: text("trigger"),
  },
  (t) => [index("import_log_step_started_idx").on(t.step, t.startedAt)],
);

export type ImportLogRow = typeof importLog.$inferSelect;
