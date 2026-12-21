/**
 * Combine duplicate organisation pages (see lib/db/src/ingestion/combineOrganisations.ts for the rules).
 * Run with --dry-run to only report. Safe to run more than once: each run only folds in pages
 * that are not yet combined, and never pairs an admin has marked as different.
 */
import { pool } from "@workspace/db";
import { runOrganisationCombines } from "@workspace/db/ingestion/combineOrganisations";

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const t0 = Date.now();
  const { plans, summary } = await runOrganisationCombines({ dryRun, log: (s) => console.log(s) });
  const kept = new Map<number, { name: string; n: number; basis: Set<string> }>();
  for (const p of plans) {
    const k = kept.get(p.keptId) ?? { name: p.keptName, n: 0, basis: new Set() };
    k.n++;
    k.basis.add(p.basis);
    kept.set(p.keptId, k);
  }
  console.log(`${dryRun ? "Would combine" : "Combined"}: ${summary.companies_house} pages by Companies House number (verified), ${summary.same_name} by same name (inferred), ${summary.acronym} by short name in brackets (inferred), ${summary.donor_name} individual donors by same cleaned name and type (inferred), into ${kept.size} pages. Failed: ${summary.failed}. Groups taken apart to keep a better page: ${summary.regrouped}.`);
  // Examples, A to Z, so the result can be checked by eye.
  const ex = [...kept.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name));
  for (const [id, k] of ex.slice(0, Number(process.env.SHOW ?? 40))) console.log(`  ${k.name} (${id}): +${k.n} pages [${[...k.basis].join(", ")}]`);
  console.log("\nBiggest combines (pages folded into one):");
  for (const [id, k] of [...kept.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 20)) console.log(`  ${k.name} (${id}): ${k.n + 1} pages → 1 [${[...k.basis].join(", ")}]`);
  console.log(`Took ${Math.round((Date.now() - t0) / 1000)}s`);
  await pool.end();
}
main().catch(async (e) => {
  console.error(e);
  await pool.end();
  process.exit(1);
});
