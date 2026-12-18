import { pgTable, serial, text, timestamp, integer, date, uniqueIndex, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { people } from "./people";
import { sources } from "./sources";
import { directnessEnum, reviewStatusEnum } from "./enums";

/**
 * Role entity: a position a person held for a period — ministerial / government posts,
 * opposition posts, other parliamentary posts, select-committee memberships, party
 * affiliations and House memberships. Imported from the UK Parliament Members API.
 *
 * Kinds (role_kind):
 *   government_post | opposition_post | other_post | committee_membership |
 *   party_affiliation | house_membership
 */
export const personRoles = pgTable(
  "person_roles",
  {
    id: serial("id").primaryKey(),
    personId: integer("person_id")
      .references(() => people.id, { onDelete: "cascade" })
      .notNull(),
    roleKind: text("role_kind").notNull(),
    /** Role title as published, e.g. "Secretary of State for Education" or "Treasury Committee". */
    title: text("title").notNull(),
    /** Extra detail as published (e.g. "Chair", department). */
    detail: text("detail"),
    house: text("house"),
    startDate: date("start_date"),
    /** Null = still held according to the source at the time of import. */
    endDate: date("end_date"),
    /** Stable key from the source, e.g. "members_api:4108:committee:1234:2019-11-12". */
    externalId: text("external_id").notNull(),
    /** Direct link to the original public page for this item. */
    sourceUrl: text("source_url"),
    sourceId: integer("source_id").references(() => sources.id, { onDelete: "set null" }),
    /** Roles from Parliament's own register are matched by Parliament member id → verified/direct. */
    directness: directnessEnum("directness").default("direct").notNull(),
    reviewStatus: reviewStatusEnum("review_status").default("auto_ingested").notNull(),
    lastSeenAt: timestamp("last_seen_at").defaultNow().notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("person_roles_external_uq").on(t.externalId),
    index("person_roles_person_idx").on(t.personId),
  ],
);

export const insertPersonRoleSchema = createInsertSchema(personRoles).omit({ id: true, createdAt: true, updatedAt: true });
export type InsertPersonRole = z.infer<typeof insertPersonRoleSchema>;
export type PersonRole = typeof personRoles.$inferSelect;

export const PERSON_ROLE_KIND_LABELS: Record<string, string> = {
  government_post: "Government post",
  opposition_post: "Opposition post",
  other_post: "Parliamentary post",
  committee_membership: "Committee membership",
  party_affiliation: "Party affiliation",
  house_membership: "House membership",
};
