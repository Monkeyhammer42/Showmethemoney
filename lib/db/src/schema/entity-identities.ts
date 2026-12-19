import { pgTable, serial, text, timestamp, integer, uniqueIndex, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { entityTypeEnum, confidenceBandEnum } from "./enums";

/**
 * Multiple external identifiers for the same logical person/org/appg (merge candidates, cross-system keys).
 * `entity_id` is the internal PK in `people`, `organisations`, or `appgs` per `entity_type`.
 */
export const entityIdentities = pgTable(
  "entity_identities",
  {
    id: serial("id").primaryKey(),
    entityType: entityTypeEnum("entity_type").notNull(),
    entityId: integer("entity_id").notNull(),
    identityType: text("identity_type").notNull(),
    identityValue: text("identity_value").notNull(),
    confidenceBand: confidenceBandEnum("confidence_band").default("high").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("entity_identities_type_value_uq").on(t.identityType, t.identityValue),
    index("entity_identities_entity_idx").on(t.entityType, t.entityId),
  ],
);

export const insertEntityIdentitySchema = createInsertSchema(entityIdentities).omit({
  id: true,
  createdAt: true,
});
export type InsertEntityIdentity = z.infer<typeof insertEntityIdentitySchema>;
export type EntityIdentity = typeof entityIdentities.$inferSelect;
