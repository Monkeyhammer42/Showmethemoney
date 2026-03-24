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

  console.log("\nImport completeness checks");
  console.log("--------------------------");

  const latestRuns = await db.execute(sql`
    select id, status, source_id, watchlist_id, records_created, records_updated, records_errored, error_message, started_at, completed_at
    from ingestion_runs
    order by id desc
    limit 20
  `);

  const rows = (latestRuns.rows ?? []) as Array<Record<string, unknown>>;
  const hasWarning = rows.some((r) => String(r.error_message ?? "").toLowerCase().includes("warning"));
  const hasFailed = rows.some((r) => String(r.status) === "failed");
  const latest = rows[0];
  if (latest) {
    console.log(
      `Latest run #${latest.id}: status=${latest.status} created=${latest.records_created} updated=${latest.records_updated} errored=${latest.records_errored}`,
    );
  }
  if (hasFailed) {
    console.log("WARNING: One or more recent ingestion runs failed.");
  }
  if (hasWarning) {
    console.log("WARNING: One or more recent ingestion runs completed with warnings.");
  }

  const linkedMembers = await db
    .select({ n: count() })
    .from(people)
    .where(isNotNull(people.parliamentMemberId));
  const totalPeople = await db.select({ n: count() }).from(people);
  const linkedPct =
    totalPeople[0]?.n
      ? Math.round((Number(linkedMembers[0]?.n ?? 0) / Number(totalPeople[0]?.n ?? 1)) * 1000) / 10
      : 0;
  console.log(`People linked to parliament_member_id: ${linkedPct}%`);

  if (linkedPct < 60) {
    console.log("WARNING: Parliament linkage coverage is low (<60%).");
  }

  console.log("\nUncategorised / failed row exports");
  console.log("------------------------------------");
  console.log(
    "Run `pnpm --filter @workspace/scripts import:assessment` to write JSONL under scripts/.cache/import-uncategorised/",
  );
  console.log("(RMFI raw rows without records, EC failures, APPG keyword hints; local importers also write samples.)");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Import report failed:", err);
    process.exit(1);
  });

