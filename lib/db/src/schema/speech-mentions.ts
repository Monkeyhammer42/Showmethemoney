import { pgTable, serial, text, timestamp, integer, date, index, uniqueIndex } from "drizzle-orm/pg-core";
import { people } from "./people";
import { organisations } from "./organisations";

/**
 * Times an MP's own words in Commons debates (Hansard) contain the name of an organisation
 * they have a declared record with. Filled by scripts/src/importers/parliament-speeches.ts.
 * The name appearing is a fact; that it means the same organisation is not checked.
 */
export const speechMentions = pgTable(
  "speech_mentions",
  {
    id: serial("id").primaryKey(),
    personId: integer("person_id").notNull().references(() => people.id, { onDelete: "cascade" }),
    organisationId: integer("organisation_id").notNull().references(() => organisations.id, { onDelete: "cascade" }),
    contributionExtId: text("contribution_ext_id").notNull(),
    sittingDate: date("sitting_date"),
    house: text("house"),
    debateTitle: text("debate_title"),
    debateExtId: text("debate_ext_id"),
    excerpt: text("excerpt"),
    matchedName: text("matched_name").notNull(),
    fetchedAt: timestamp("fetched_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("speech_mentions_unique").on(t.personId, t.organisationId, t.contributionExtId),
    index("speech_mentions_person_idx").on(t.personId),
  ],
);

/** One row per MP and organisation pair already searched, so later runs only search new or stale pairs. */
export const speechSearches = pgTable(
  "speech_searches",
  {
    personId: integer("person_id").notNull().references(() => people.id, { onDelete: "cascade" }),
    organisationId: integer("organisation_id").notNull().references(() => organisations.id, { onDelete: "cascade" }),
    searchedAt: timestamp("searched_at").defaultNow().notNull(),
    found: integer("found").notNull().default(0),
  },
  (t) => [uniqueIndex("speech_searches_pair").on(t.personId, t.organisationId)],
);
