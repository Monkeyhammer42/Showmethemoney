/**
 * Date check: compares each record's stored day with the day its source's raw row gives.
 * Reports, per source, how many match, how many are a day later / a day earlier, and other differences.
 * With --fix, sets each mismatching record to the day re-derived from its raw row (never "minus one day").
 * Also checks Electoral Commission received/accepted days in donation_details.
 */
import { pool } from "@workspace/db";
import { expectedDonationDays, expectedRecordDay, sourceKind } from "./lib/source-dates.js";

type Tally = { checked: number; same: number; dayLater: number; dayEarlier: number; other: number; noSourceDate: number; storedButNoSourceDate: number; notDerivable: number; fixed: number };
const blank = (): Tally => ({ checked: 0, same: 0, dayLater: 0, dayEarlier: 0, other: 0, noSourceDate: 0, storedButNoSourceDate: 0, notDerivable: 0, fixed: 0 });

function diffDays(stored: string, expected: string): number {
  return Math.round((Date.parse(`${stored}T00:00:00Z`) - Date.parse(`${expected}T00:00:00Z`)) / 86400000);
}

async function main() {
  const fix = process.argv.includes("--fix");
  const show = Number(process.env.SHOW ?? 5);
  const tallies = new Map<string, Tally>();
  const examples = new Map<string, string[]>();
  const fixes: { id: number; day: string | null }[] = [];
  const ddFixes: { id: number; received: string | null; accepted: string | null }[] = [];
  const dd = blank();
  const ddExamples: string[] = [];

  let lastId = 0;
  for (;;) {
    const { rows } = await pool.query(
      `select r.id, r.ec_ref, s.name as source,
              to_char(r.date, 'YYYY-MM-DD"T"HH24:MI:SS') as stored, raw.raw_data,
              d.id as dd_id, to_char(d.received_date, 'YYYY-MM-DD') as received, to_char(d.accepted_date, 'YYYY-MM-DD') as accepted
         from records r
         join sources s on s.id = r.source_id
         join source_records_raw raw on raw.id = r.raw_source_row_id
         left join donation_details d on d.record_id = r.id
        where r.id > $1 order by r.id limit 5000`,
      [lastId],
    );
    if (!rows.length) break;
    lastId = rows[rows.length - 1].id;
    for (const row of rows) {
      let raw: Record<string, unknown>;
      try {
        raw = JSON.parse(row.raw_data ?? "");
      } catch {
        continue;
      }
      const kind = sourceKind(row.source);
      const t = tallies.get(row.source) ?? blank();
      tallies.set(row.source, t);
      t.checked++;
      const expected = expectedRecordDay(kind, raw, row.stored);
      const storedDay: string | null = row.stored ? row.stored.slice(0, 10) : null;
      if (expected === undefined) t.notDerivable++;
      else if (expected === null) {
        t.noSourceDate++;
        // The source gives no real day (missing, or not a real date such as "1900-01-00") but one is stored.
        if (row.stored) {
          t.storedButNoSourceDate++;
          const ex = examples.get(row.source) ?? [];
          if (ex.length < show) ex.push(`record ${row.id}: stored ${row.stored}, source gives no real date`);
          examples.set(row.source, ex);
          fixes.push({ id: row.id, day: null });
        }
      }
      else if (storedDay === expected && (!row.stored || row.stored.endsWith("T00:00:00"))) t.same++;
      else {
        const n = storedDay ? diffDays(storedDay, expected) : NaN;
        if (n === 1) t.dayLater++;
        else if (n === -1) t.dayEarlier++;
        else if (n === 0) t.same++; // same day, but a time was kept: tidy to midnight
        else t.other++;
        if (n !== 0) {
          const ex = examples.get(row.source) ?? [];
          if (ex.length < show) ex.push(`record ${row.id}${row.ec_ref ? ` (${row.ec_ref})` : ""}: stored ${row.stored ?? "none"}, source says ${expected}`);
          examples.set(row.source, ex);
        }
        fixes.push({ id: row.id, day: expected });
      }
      if (kind === "ec" && row.dd_id) {
        dd.checked++;
        const want = expectedDonationDays(raw);
        const ok = want.received === row.received && want.accepted === row.accepted;
        if (ok) dd.same++;
        else {
          dd.other++;
          if (ddExamples.length < show) ddExamples.push(`record ${row.id} (${row.ec_ref}): stored received ${row.received} accepted ${row.accepted}; source says ${want.received} / ${want.accepted}`);
          ddFixes.push({ id: row.dd_id, ...want });
        }
      }
    }
  }

  console.log("Source | checked | same day | stored a day later | stored a day earlier | other difference | source gives no date (of which a date is stored) | cannot re-derive");
  for (const [src, t] of [...tallies].sort((a, b) => b[1].checked - a[1].checked)) {
    console.log(`${src} | ${t.checked} | ${t.same} | ${t.dayLater} | ${t.dayEarlier} | ${t.other} | ${t.noSourceDate} (${t.storedButNoSourceDate}) | ${t.notDerivable}`);
    for (const e of examples.get(src) ?? []) console.log(`    e.g. ${e}`);
  }
  console.log(`EC donation details (received/accepted) | checked ${dd.checked} | same ${dd.same} | different ${dd.other}`);
  for (const e of ddExamples) console.log(`    e.g. ${e}`);
  console.log(`Records to correct: ${fixes.length}; donation details to correct: ${ddFixes.length}`);

  if (fix) {
    for (let i = 0; i < fixes.length; i += 1000) {
      const part = fixes.slice(i, i + 1000);
      await pool.query(
        `update records r set date = case when v.day is null then null else v.day::date::timestamp end, updated_at = now()
           from unnest($1::int[], $2::text[]) as v(id, day) where r.id = v.id`,
        [part.map((f) => f.id), part.map((f) => f.day)],
      );
    }
    for (let i = 0; i < ddFixes.length; i += 1000) {
      const part = ddFixes.slice(i, i + 1000);
      await pool.query(
        `update donation_details d set received_date = v.r::date::timestamp, accepted_date = v.a::date::timestamp
           from unnest($1::int[], $2::text[], $3::text[]) as v(id, r, a) where d.id = v.id`,
        [part.map((f) => f.id), part.map((f) => f.received), part.map((f) => f.accepted)],
      );
    }
    console.log(`Corrected ${fixes.length} records and ${ddFixes.length} donation details from their raw source rows.`);
  } else {
    console.log("Report only. Run with --fix to correct them.");
  }
  await pool.end();
}

main().catch(async (e) => {
  console.error(e);
  await pool.end();
  process.exit(1);
});
