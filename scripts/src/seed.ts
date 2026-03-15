import { db, pool } from "@workspace/db";
import {
  sources,
  sourceDocuments,
  sourceRecordsRaw,
  people,
  organisations,
  records,
  donationDetails,
  relationships,
} from "@workspace/db/schema";

async function seed() {
  console.log("Seeding database...");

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

  const [person] = await db
    .insert(people)
    .values({
      name: "Rt Hon Eleanor Whitfield MP",
      slug: "eleanor-whitfield",
      party: "Conservative",
      chamber: "House of Commons",
      constituency: "North Wiltshire",
    })
    .returning();
  console.log(`  Created person: ${person.id} (${person.name})`);

  const [org] = await db
    .insert(organisations)
    .values({
      name: "Whitfield Industrial Holdings Ltd",
      slug: "whitfield-industrial-holdings",
      orgType: "Private Company",
      companiesHouseId: "12345678",
    })
    .returning();
  console.log(`  Created organisation: ${org.id} (${org.name})`);

  const [record] = await db
    .insert(records)
    .values({
      title: "Donation from Whitfield Industrial Holdings Ltd",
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
    .returning();
  console.log(`  Created record: ${record.id} (${record.title})`);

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
