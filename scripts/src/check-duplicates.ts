/**
 * Duplicate checker (see lib/db/src/ingestion/duplicateChecker.ts for the rules).
 * Looks up each possible duplicate in official records and combines only pairs the records agree on.
 * Run with --dry-run to only report. Every decision and its reasons are stored in duplicate_checks.
 */
import { pool } from "@workspace/db";
import { runDuplicateCheck } from "@workspace/db/ingestion/duplicateChecker";

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const t0 = Date.now();
  const { results, summary } = await runDuplicateCheck({ dryRun, log: (s) => console.log(s) });
  const p = summary.people;
  const o = summary.organisations;
  console.log(`People: ${p.same} same, ${p.different} different, ${p.unsure} not settled by the records, ${p.grouped} linked (individual donors).${dryRun ? "" : ` Combined ${p.combined}, failed ${p.failed}.`}`);
  console.log(`Organisations: ${o.same} same, ${o.different} different, ${o.unsure} not settled by the records, ${o.grouped} linked (individual donors).${dryRun ? "" : ` Combined ${o.combined}, failed ${o.failed}.`}`);
  const show = Number(process.env.SHOW ?? 60);
  for (const d of ["same", "unsure", "grouped", "different"] as const) {
    const list = results.filter((r) => r.decision === d);
    if (!list.length) continue;
    console.log(`\n${d.toUpperCase()} (${list.length}), first ${Math.min(show, list.length)}:`);
    for (const r of list.slice(0, show)) {
      console.log(`- [${r.entityType}] ${r.a.name} (${r.a.id}) / ${r.b.name} (${r.b.id})${r.strength ? ` [${r.strength}]` : ""}`);
      for (const why of r.reasons) console.log(`    ${why}`);
    }
  }
  console.log(`Took ${Math.round((Date.now() - t0) / 1000)}s`);
  await pool.end();
}
main().catch(async (e) => {
  console.error(e);
  await pool.end();
  process.exit(1);
});
