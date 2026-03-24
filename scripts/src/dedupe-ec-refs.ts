/**
 * Remove duplicate canonical records that share the same source + EC ref (keeps lowest id).
 * Run after schema + backfill. Safe to run multiple times.
 *
 * pnpm --filter @workspace/scripts exec tsx ./src/dedupe-ec-refs.ts
 */
import { pool } from "@workspace/db";
import { deleteRecordById } from "@workspace/db/queries";

type DupRow = {
  source_id: string | number;
  keep_id: string | number;
  all_ids: number[];
};

async function main() {
  const { rows } = await pool.query<DupRow>(`
    SELECT
      source_id,
      min(id) AS keep_id,
      array_agg(id ORDER BY id) AS all_ids
    FROM records
    WHERE ec_ref IS NOT NULL AND trim(ec_ref) <> ''
    GROUP BY source_id, lower(trim(ec_ref))
    HAVING count(*) > 1
  `);

  if (rows.length === 0) {
    console.log("No duplicate EC ref groups found.");
    return;
  }

  let deleted = 0;
  for (const row of rows) {
    const keep = Number(row.keep_id);
    const allIds = Array.isArray(row.all_ids) ? row.all_ids.map(Number) : [];
    for (const id of allIds) {
      if (id === keep) continue;
      const r = await deleteRecordById(id);
      if (!r.ok) {
        console.error(`Failed to delete record ${id}: ${r.error ?? "unknown"}`);
        continue;
      }
      deleted++;
      console.log(`Deleted #${id} (kept #${keep}, source_id=${row.source_id})`);
    }
  }
  console.log(`Done. Removed ${deleted} duplicate row(s) across ${rows.length} group(s).`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
