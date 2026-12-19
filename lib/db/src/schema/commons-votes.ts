import { pgTable, integer, text, date, smallint, timestamp, primaryKey, index } from "drizzle-orm/pg-core";

/**
 * House of Commons votes (divisions), from the official Commons Votes API.
 * Filled by scripts/src/importers/commons-votes.ts. Each MP's vote is stored as recorded
 * (Aye or No) with the party the record gives at the time. MPs with no vote recorded are not stored.
 */
export const commonsDivisions = pgTable("commons_divisions", {
  divisionId: integer("division_id").primaryKey(),
  date: date("date").notNull(),
  number: integer("number"),
  title: text("title").notNull(),
  ayeCount: integer("aye_count").notNull(),
  noCount: integer("no_count").notNull(),
  publicationUpdated: text("publication_updated"),
  fetchedAt: timestamp("fetched_at").defaultNow().notNull(),
});

/** vote: 1 = Aye, 2 = No (tellers included). */
export const commonsVotes = pgTable(
  "commons_votes",
  {
    divisionId: integer("division_id").notNull(),
    memberId: integer("member_id").notNull(),
    vote: smallint("vote").notNull(),
    party: text("party"),
  },
  (t) => [primaryKey({ columns: [t.divisionId, t.memberId] }), index("commons_votes_member").on(t.memberId)],
);
