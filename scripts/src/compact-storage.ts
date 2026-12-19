/**
 * Keeps the database small without losing information.
 *
 * 1. Copies of records saved before an import touched them (records_history) are deleted when
 *    the next state of that record shows no value replaced by a different value. Those copies only
 *    show a field being filled in, or nothing at all.
 * 2. Stored source rows are slimmed: repeated field labels and links, and empty columns, are left
 *    out. Every value is kept (see slimRaw).
 * 3. The tables are rewritten so the freed space is given back.
 *
 * Safe to run more than once. Prints the database size before and after.
 */
import { pool } from "@workspace/db";
import { slimRaw } from "@workspace/db/ingestion/slimRaw";

const size = async () =>
  (await pool.query(`select pg_size_pretty(pg_database_size(current_database())) s, pg_database_size(current_database()) b`)).rows[0] as { s: string; b: string };

// Fields whose change is worth keeping a copy for. Snapshot keys are camelCase; the record columns snake_case.
const FIELDS: [string, string][] = [
  ["title", "title"],
  ["summary", "summary"],
  ["recordType", "record_type::text"],
  ["personId", "person_id::text"],
  ["organisationId", "organisation_id::text"],
  ["recipientOrganisationId", "recipient_organisation_id::text"],
  ["appgId", "appg_id::text"],
  ["directness", "directness::text"],
  ["confidenceBand", "confidence_band::text"],
  ["externalId", "external_id"],
  ["ecRef", "ec_ref"],
  ["isActive", "is_active::text"],
];

async function compactHistory(): Promise<number> {
  // "next" = the following copy of the same record, or the record as it is now.
  const nextJson = `jsonb_build_object(${FIELDS.map(([k, col]) => `'${k}', r.${col}`).join(", ")}, 'amount', r.amount::numeric::text, 'date', r.date)`;
  const differs = [
    ...FIELDS.map(([k]) => `(h.s->>'${k}' is not null and h.n->>'${k}' is not null and h.s->>'${k}' <> h.n->>'${k}')`),
    `(h.s->>'amount' is not null and h.n->>'amount' is not null and (h.s->>'amount')::numeric <> (h.n->>'amount')::numeric)`,
    `(h.s->>'date' is not null and h.n->>'date' is not null and (h.s->>'date')::timestamptz::date <> (h.n->>'date')::timestamptz::date)`,
  ].join(" or ");
  const res = await pool.query(`
    with x as (
      select h.id, h.snapshot s,
             coalesce(lead(h.snapshot) over (partition by h.record_id order by h.id), ${nextJson}) n
        from records_history h join records r on r.id = h.record_id
    )
    delete from records_history d using x h
     where d.id = h.id and not (${differs})`);
  return res.rowCount ?? 0;
}

async function slimRawRows(): Promise<number> {
  let changed = 0;
  let lastId = 0;
  for (;;) {
    const { rows } = await pool.query(`select id, raw_data from source_records_raw where id > $1 order by id limit 2000`, [lastId]);
    if (!rows.length) break;
    lastId = rows[rows.length - 1].id;
    const ids: number[] = [];
    const data: string[] = [];
    for (const r of rows) {
      const s = slimRaw(r.raw_data);
      if (s != null && s !== r.raw_data) {
        ids.push(r.id);
        data.push(s);
      }
    }
    if (ids.length) {
      await pool.query(
        `update source_records_raw t set raw_data = u.d from unnest($1::int[], $2::text[]) u(id, d) where t.id = u.id`,
        [ids, data],
      );
      changed += ids.length;
    }
  }
  return changed;
}

async function main() {
  const before = await size();
  console.log(`Database size before: ${before.s}`);
  const h = await compactHistory();
  console.log(`Record copies deleted (no value replaced): ${h}`);
  const r = await slimRawRows();
  console.log(`Source rows slimmed: ${r}`);
  for (const t of ["records_history", "source_records_raw"]) {
    // A full rewrite gives the space back; it is only worth it after a large clean-up.
    const big = (t === "records_history" ? h : r) > 1000;
    await pool.query(big ? `vacuum full ${t}` : `vacuum ${t}`);
  }
  const after = await size();
  console.log(`Database size after: ${after.s} (${Math.round((Number(before.b) - Number(after.b)) / 1e6)} MB smaller)`);
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
