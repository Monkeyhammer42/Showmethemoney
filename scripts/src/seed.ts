import { db, pool } from "@workspace/db";
import {
  sources,
  sourceDocuments,
  sourceRecordsRaw,
  sourceWatchlist,
  people,
  organisations,
  records,
  donationDetails,
  relationships,
} from "@workspace/db/schema";
import { and, eq } from "drizzle-orm";

async function seed() {
  console.log("Seeding database...");

  const existingWatchlist = await db
    .select({ id: sourceWatchlist.id })
    .from(sourceWatchlist)
    .where(eq(sourceWatchlist.url, "https://search.electoralcommission.org.uk/"))
    .limit(1);
  if (existingWatchlist.length === 0) {
    const [watchlist] = await db
      .insert(sourceWatchlist)
      .values({
        name: "Electoral Commission - Donations (MPs)",
        url: "https://search.electoralcommission.org.uk/",
        sourceType: "electoral_commission",
        checkFrequency: "daily",
        isActive: true,
      })
      .returning();
    console.log(`  Created watchlist entry: ${watchlist.id} (${watchlist.name})`);
  } else {
    console.log(`  Watchlist entry already exists for Electoral Commission.`);
  }

  const [source] = await db
    .insert(sources)
    .values({
      name: "Electoral Commission - Donations Q4 2024",
      sourceType: "electoral_commission",
      url: "https://search.electoralcommission.org.uk/",
      retrievedAt: new Date("2025-01-15T10:00:00Z"),
      excerpt:
        "Donation of £25,000 from Whitfield Industrial Holdings Ltd to the Rt Hon Eleanor Whitfield MP, registered 12 December 2024. Donor status: company, registered in England and Wales.",
      reviewStatus: "auto_ingested",
    })
    .returning();
  console.log(`  Created source: ${source.id}`);

  const [sourceDoc] = await db
    .insert(sourceDocuments)
    .values({
      sourceId: source.id,
      filename: "ec-donations-q4-2024.csv",
      mimeType: "text/csv",
      storageUrl: "https://example.com/storage/ec-donations-q4-2024.csv",
    })
    .returning();
  console.log(`  Created source document: ${sourceDoc.id}`);

  const [rawRow] = await db
    .insert(sourceRecordsRaw)
    .values({
      sourceId: source.id,
      rawData: JSON.stringify({
        recipient: "Rt Hon Eleanor Whitfield MP",
        donor: "Whitfield Industrial Holdings Ltd",
        amount: "25000.00",
        type: "monetary",
        received: "2024-12-01",
        accepted: "2024-12-12",
        reported: "2025-01-10",
      }),
      rowIndex: 1,
    })
    .returning();
  console.log(`  Created raw source row: ${rawRow.id}`);

  const personSlug = "eleanor-whitfield";
  const personRow = await db
    .select()
    .from(people)
    .where(eq(people.slug, personSlug))
    .limit(1);
  const person =
    personRow[0] ??
    (
      await db
        .insert(people)
        .values({
          name: "Rt Hon Eleanor Whitfield MP",
          slug: personSlug,
          party: "Conservative",
          chamber: "House of Commons",
          constituency: "North Wiltshire",
        })
        .returning()
    )[0];
  console.log(
    `  ${personRow[0] ? "Using existing" : "Created"} person: ${person.id} (${person.name})`,
  );

  const orgSlug = "whitfield-industrial-holdings";
  const orgRow = await db
    .select()
    .from(organisations)
    .where(eq(organisations.slug, orgSlug))
    .limit(1);
  const org =
    orgRow[0] ??
    (
      await db
        .insert(organisations)
        .values({
          name: "Whitfield Industrial Holdings Ltd",
          slug: orgSlug,
          orgType: "Private Company",
          companiesHouseId: "12345678",
        })
        .returning()
    )[0];
  console.log(
    `  ${orgRow[0] ? "Using existing" : "Created"} organisation: ${org.id} (${org.name})`,
  );

  const recordTitle = "Donation from Whitfield Industrial Holdings Ltd";
  const recordRow = await db
    .select()
    .from(records)
    .where(
      and(
        eq(records.title, recordTitle),
        eq(records.sourceId, source.id),
        eq(records.personId, person.id),
        eq(records.organisationId, org.id),
      ),
    )
    .limit(1);
  const record =
    recordRow[0] ??
    (
      await db
        .insert(records)
        .values({
          title: recordTitle,
          summary:
            "A monetary donation of £25,000 was recorded as received by Rt Hon Eleanor Whitfield MP from Whitfield Industrial Holdings Ltd, according to Electoral Commission records.",
          recordType: "donation",
          date: new Date("2024-12-01"),
          amount: "25000.00",
          reviewStatus: "auto_ingested",
          directness: "direct",
          confidenceBand: "high",
          sourceId: source.id,
          rawSourceRowId: rawRow.id,
          personId: person.id,
          organisationId: org.id,
        })
        .returning()
    )[0];
  console.log(
    `  ${recordRow[0] ? "Using existing" : "Created"} record: ${record.id} (${record.title})`,
  );

  if (!recordRow[0]) {
    const [donDetail] = await db
      .insert(donationDetails)
      .values({
        recordId: record.id,
        donorName: "Whitfield Industrial Holdings Ltd",
        donorType: "Company",
        amount: "25000.00",
        receivedDate: new Date("2024-12-01"),
        acceptedDate: new Date("2024-12-12"),
      })
      .returning();
    console.log(`  Created donation detail: ${donDetail.id}`);
  } else {
    console.log(`  Donation detail skipped (record already existed).`);
  }

  if (!recordRow[0]) {
    const [rel] = await db
      .insert(relationships)
      .values({
        relationType: "donated_to",
        sourceEntityId: org.id,
        sourceEntityType: "organisation",
        targetEntityId: person.id,
        targetEntityType: "person",
        recordId: record.id,
        sourceId: source.id,
        directness: "direct",
        confidenceBand: "high",
        reviewStatus: "auto_ingested",
        label: "Donated £25,000",
      })
      .returning();
    console.log(`  Created relationship: ${rel.id}`);
  } else {
    console.log(`  Relationship skipped (record already existed).`);
  }

  // Simple demo interest record linking the same person and organisation
  const interestTitle =
    "Registered interest: advisory role with Whitfield Industrial Holdings Ltd";
  const existingInterest = await db
    .select()
    .from(records)
    .where(
      and(
        eq(records.title, interestTitle),
        eq(records.personId, person.id),
        eq(records.organisationId, org.id),
        eq(records.recordType, "interest"),
      ),
    )
    .limit(1);

  if (existingInterest.length === 0) {
    const [interestRecord] = await db
      .insert(records)
      .values({
        title: interestTitle,
        summary:
          "Registered interest indicating an advisory or professional connection between Rt Hon Eleanor Whitfield MP and Whitfield Industrial Holdings Ltd.",
        recordType: "interest",
        date: new Date("2023-06-01"),
        amount: null,
        reviewStatus: "auto_ingested",
        directness: "direct",
        confidenceBand: "medium",
        sourceId: source.id,
        rawSourceRowId: rawRow.id,
        personId: person.id,
        organisationId: org.id,
      })
      .returning();

    console.log(`  Created interest record: ${interestRecord.id} (${interestRecord.title})`);
  } else {
    console.log(`  Interest record already exists, skipping.`);
  }

  console.log("\nSeed complete! The vertical slice is ready.");
  console.log(`\nNavigate to:`);
  console.log(`  Person: /person/eleanor-whitfield`);
  console.log(`  Record: /records/${record.id}`);
  console.log(`  Source: /sources/${source.id}`);

  await pool.end();
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
