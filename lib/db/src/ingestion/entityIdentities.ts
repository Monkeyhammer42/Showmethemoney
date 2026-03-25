import { db } from "../index.js";
import { entityIdentities } from "../schema/index.js";

type EntityRefLike = { type: "person" | "organisation" | "appg"; id: number };

/** Register a strong external key for an entity (idempotent). Conflicts are ignored (unique per identity key). */
export async function ensureEntityIdentity(
  ref: EntityRefLike,
  identityType: string,
  identityValue: string,
  confidenceBand: "low" | "medium" | "high" = "high",
): Promise<void> {
  const v = identityValue.trim();
  if (!v) return;

  await db
    .insert(entityIdentities)
    .values({
      entityType: ref.type,
      entityId: ref.id,
      identityType,
      identityValue: v,
      confidenceBand,
    })
    .onConflictDoNothing({
      target: [entityIdentities.identityType, entityIdentities.identityValue],
    });
}
