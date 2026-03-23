import { db, donationDetails, organisations, records, relationships, sources } from "@workspace/db";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { pool } from "./pipeline.js";

async function main() {
  console.log("Cleanup EC individual donor organisations");
  console.log("========================================");

  const donationRows = await db
    .select({
      recordId: records.id,
      organisationId: records.organisationId,
    })
    .from(records)
    .innerJoin(donationDetails, eq(donationDetails.recordId, records.id))
    .innerJoin(sources, eq(sources.id, records.sourceId))
    .where(
      and(
        eq(records.recordType, "donation"),
        eq(sources.sourceType, "electoral_commission"),
        sql`coalesce(lower(${donationDetails.donorType}), '') like 'individual%'`,
      ),
    );

  const recordIds = donationRows.map((r) => r.recordId);
  const orgIds = [...new Set(donationRows.map((r) => r.organisationId).filter((v): v is number => v != null))];

  if (recordIds.length === 0) {
    console.log("No EC individual-donor donation records found. Nothing to clean.");
    await pool.end();
    return;
  }

  console.log(`Matched donation records: ${recordIds.length}`);
  console.log(`Linked organisation ids: ${orgIds.length}`);

  await db
    .update(records)
    .set({ organisationId: null, updatedAt: new Date() })
    .where(inArray(records.id, recordIds));

  await db
    .delete(relationships)
    .where(
      and(
        inArray(relationships.recordId, recordIds),
        eq(relationships.sourceEntityType, "organisation"),
        eq(relationships.relationType, "received_donation_from"),
      ),
    );

  if (orgIds.length > 0) {
    const stillReferenced = await db
      .select({ organisationId: records.organisationId })
      .from(records)
      .where(inArray(records.organisationId, orgIds));
    const stillReferencedSet = new Set(stillReferenced.map((r) => r.organisationId).filter((v): v is number => v != null));
    const deletableOrgIds = orgIds.filter((id) => !stillReferencedSet.has(id));

    if (deletableOrgIds.length > 0) {
      await db
        .delete(organisations)
        .where(
          and(
            inArray(organisations.id, deletableOrgIds),
            sql`coalesce(lower(${organisations.orgType}), '') like 'individual%'`,
            isNull(organisations.companiesHouseId),
          ),
        );
    }

    console.log(`Deleted orphan individual donor organisations: ${deletableOrgIds.length}`);
  }

  console.log("Cleanup complete.");
  await pool.end();
}

main().catch(async (err) => {
  console.error("Cleanup failed:", err);
  await pool.end();
  process.exit(1);
});

