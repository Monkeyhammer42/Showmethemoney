import { db, people, organisations, appgs, records } from "@workspace/db";
import { sql, count, and, isNotNull, eq, inArray } from "drizzle-orm";

async function scalarCount(label: string, query: Promise<Array<{ n: number }>>) {
  const rows = await query;
  console.log(`${label}: ${rows[0]?.n ?? 0}`);
}

async function main() {
  console.log("Import validation report");
  console.log("========================");

  await scalarCount("People", db.select({ n: count() }).from(people));
  await scalarCount("People with parliament_member_id", db.select({ n: count() }).from(people).where(isNotNull(people.parliamentMemberId)));
  await scalarCount("Organisations", db.select({ n: count() }).from(organisations));
  await scalarCount("APPGs", db.select({ n: count() }).from(appgs));
  await scalarCount("Records (total)", db.select({ n: count() }).from(records));

  await scalarCount(
    "Records: donations",
    db.select({ n: count() }).from(records).where(eq(records.recordType, "donation")),
  );
  await scalarCount(
    "Records: interests",
    db.select({ n: count() }).from(records).where(eq(records.recordType, "interest")),
  );
  await scalarCount(
    "Records: travel",
    db.select({ n: count() }).from(records).where(eq(records.recordType, "travel")),
  );
  await scalarCount(
    "Records: appg officer/support",
    db.select({ n: count() }).from(records).where(inArray(records.recordType, ["appg_officer", "appg_support"])),
  );

  const linkage = await db.execute(sql`
    select
      sum(case when person_id is not null then 1 else 0 end)::int as person_links,
      sum(case when organisation_id is not null then 1 else 0 end)::int as organisation_links,
      sum(case when appg_id is not null then 1 else 0 end)::int as appg_links
    from records
  `);
  const row = (linkage.rows?.[0] ?? {}) as Record<string, unknown>;
  console.log(`Linked records -> people: ${Number(row.person_links ?? 0)}`);
  console.log(`Linked records -> organisations: ${Number(row.organisation_links ?? 0)}`);
  console.log(`Linked records -> appgs: ${Number(row.appg_links ?? 0)}`);

  const recent = await db
    .select({
      n: count(),
    })
    .from(records)
    .where(
      and(
        isNotNull(records.personId),
        inArray(records.recordType, ["donation", "interest", "travel"]),
      ),
    );
  console.log(`Person-linked financial records: ${recent[0]?.n ?? 0}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Import report failed:", err);
    process.exit(1);
  });

