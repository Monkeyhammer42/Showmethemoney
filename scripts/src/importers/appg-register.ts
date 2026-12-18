/**
 * APPG step.
 *
 * APPG links now come from the "Appg" field that MPs fill in on the Register of Interests
 * (see importers/rmfi.ts). This step used to guess APPG names, officer roles and supporters
 * from free text, which produced wrong data ("Chair of for Boxing", organisations named after
 * whole sentences). This step now only removes those guessed records and anything that was
 * created just for them. It also removes trip-sponsor organisations that no record uses any more
 * (sponsors now share one name scope with the register's other declarations).
 * Nothing from an official structured field is removed.
 */
import { db, pool } from "@workspace/db";
import { sql } from "drizzle-orm";
import { parseImportCli } from "../lib/import-cli.js";

async function count(q: ReturnType<typeof sql>): Promise<number> {
  const r = await db.execute(q);
  return Number((r.rows[0] as { n: string | number } | undefined)?.n ?? 0);
}

async function main() {
  console.log("APPG step: remove guessed APPG records");
  console.log("======================================");
  const { dryRun } = parseImportCli(process.argv);

  const guessed = sql`select id from records where record_type in ('appg_officer', 'appg_support') and parse_version = 'appg_v1'`;
  const nRecords = await count(sql`select count(*) as n from (${guessed}) g`);
  console.log(`Guessed APPG records: ${nRecords}`);
  if (dryRun) {
    console.log("Dry run: nothing removed.");
    await pool.end();
    return;
  }

  await db.transaction(async (tx) => {
    // 1. The guessed records and their details/links.
    await tx.execute(sql`create temporary table guessed_records on commit drop as ${guessed}`);
    await tx.execute(sql`delete from relationships where record_id in (select id from guessed_records)`);
    await tx.execute(sql`delete from appg_officer_details where record_id in (select id from guessed_records)`);
    await tx.execute(sql`delete from appg_support_details where record_id in (select id from guessed_records)`);
    await tx.execute(sql`update entity_links set source_record_id = null where source_record_id in (select id from guessed_records)`);
    await tx.execute(sql`update ingestion_run_items set record_id = null where record_id in (select id from guessed_records)`);
    await tx.execute(sql`delete from records where id in (select id from guessed_records)`);

    // 2. Organisations created only for the guessed "supporter" records, now unused.
    await tx.execute(sql`
      create temporary table orphan_orgs on commit drop as
      select o.id from organisations o
      where exists (select 1 from entity_identities i where i.entity_type = 'organisation' and i.entity_id = o.id
                    and i.identity_type in ('name_in:appg:provider', 'name_in:rmfi:sponsor'))
        and not exists (select 1 from entity_identities i where i.entity_type = 'organisation' and i.entity_id = o.id
                        and i.identity_type not in ('name_in:appg:provider', 'name_in:rmfi:sponsor'))
        and not exists (select 1 from records r where r.organisation_id = o.id or r.recipient_organisation_id = o.id)
        and not exists (select 1 from relationships x where x.source_entity_type = 'organisation' and x.source_entity_id = o.id and x.record_id is not null)`);

    // 3. APPGs no record points to any more (the guessed names).
    await tx.execute(sql`
      create temporary table orphan_appgs on commit drop as
      select a.id from appgs a where not exists (select 1 from records r where r.appg_id = a.id)`);

    for (const [table, type] of [["orphan_orgs", "organisation"], ["orphan_appgs", "appg"]] as const) {
      const ids = sql.raw(`(select id from ${table})`);
      await tx.execute(sql`delete from entity_identities where entity_type = ${type} and entity_id in ${ids}`);
      await tx.execute(sql`delete from entity_duplicate_suggestions where entity_type = ${type} and (entity_id_low in ${ids} or entity_id_high in ${ids})`);
      await tx.execute(sql`delete from entity_links where (from_entity_type = ${type} and from_entity_id in ${ids}) or (to_entity_type = ${type} and to_entity_id in ${ids})`);
      await tx.execute(sql`delete from relationships where (source_entity_type = ${type} and source_entity_id in ${ids}) or (target_entity_type = ${type} and target_entity_id in ${ids})`);
    }
    const orgs = await tx.execute(sql`delete from organisations where id in (select id from orphan_orgs)`);
    const appgs = await tx.execute(sql`delete from appgs where id in (select id from orphan_appgs)`);
    console.log(`Removed ${nRecords} guessed records, ${orgs.rowCount ?? 0} organisations and ${appgs.rowCount ?? 0} APPGs that only they used.`);
  });

  await pool.end();
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
