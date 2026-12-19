import { pgTable, serial, text, timestamp, integer, date, numeric, boolean, index, uniqueIndex } from "drizzle-orm/pg-core";
import { people } from "./people";

/**
 * Payments MPs declare for outside work (Register of Members' Financial Interests, category 1),
 * one row per payment entry, with the job entry it belongs to. Filled by
 * scripts/src/importers/parliament-earnings.ts. Hours and amounts are as the MP declared them.
 */
export const secondJobPayments = pgTable(
  "second_job_payments",
  {
    id: serial("id").primaryKey(),
    interestId: integer("interest_id").notNull(),
    parentInterestId: integer("parent_interest_id").notNull(),
    personId: integer("person_id").references(() => people.id, { onDelete: "set null" }),
    parliamentMemberId: integer("parliament_member_id").notNull(),
    memberName: text("member_name").notNull(),
    payerName: text("payer_name"),
    payerBusiness: text("payer_business"),
    jobTitle: text("job_title"),
    /** "Ad hoc" or "Ongoing" */
    paymentKind: text("payment_kind").notNull(),
    receivedDate: date("received_date"),
    startDate: date("start_date"),
    endDate: date("end_date"),
    regularity: text("regularity"),
    value: numeric("value", { precision: 14, scale: 2 }),
    hours: numeric("hours", { precision: 10, scale: 2 }),
    hoursPeriod: text("hours_period"),
    hoursDetails: text("hours_details"),
    paymentType: text("payment_type"),
    paymentDescription: text("payment_description"),
    donated: boolean("donated"),
    registrationDate: date("registration_date"),
    fetchedAt: timestamp("fetched_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("second_job_payments_interest").on(t.interestId), index("second_job_payments_person").on(t.personId)],
);
