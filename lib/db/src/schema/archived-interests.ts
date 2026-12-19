import { pgTable, serial, integer, text, date, numeric, index } from "drizzle-orm/pg-core";
import { people } from "./people";
import { organisations } from "./organisations";

/**
 * Older entries from the House of Commons Register of Members' Financial Interests (2000 onwards),
 * from mySociety's all-time register (CC BY 4.0), which is built from Parliament's published registers.
 * Only entries no longer on the current register are kept (the current register is imported separately).
 * Filled by scripts/src/importers/archived-interests.ts.
 *
 * The MP is matched by Parliament's member number. An organisation is linked only when a name read from
 * the entry's text exactly matches an organisation page here, so every organisation link is "by name only".
 */
export const archivedInterests = pgTable(
  "archived_interests",
  {
    id: serial("id").primaryKey(),
    personId: integer("person_id").references(() => people.id, { onDelete: "set null" }),
    memberId: integer("member_id"),
    memberName: text("member_name").notNull(),
    /** "member number" (mySociety's people list gives Parliament's number) or "name and dates" (one Commons member of that exact name, sitting at the time). */
    memberMatchedBy: text("member_matched_by"),
    category: text("category").notNull(),
    /** work | gift | money | declared */
    kind: text("kind").notNull(),
    text: text("text").notNull(),
    firstSeen: date("first_seen"),
    lastSeen: date("last_seen"),
    /** Only when the entry gives exactly one £ amount. */
    amount: numeric("amount", { precision: 14, scale: 2 }),
    organisationId: integer("organisation_id").references(() => organisations.id, { onDelete: "set null" }),
    orgNameInText: text("org_name_in_text"),
  },
  (t) => [index("archived_interests_person").on(t.personId), index("archived_interests_org").on(t.organisationId)],
);
