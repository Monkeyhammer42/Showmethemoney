/**
 * After pages are combined, the kept page takes the plainest web address of its group
 * ("co-operative-party" rather than "co-operative-party-5"). The two pages swap addresses, so every
 * old address still works: a folded-in page's address always opens the kept page.
 * The swap is noted on the combine (moved.slugSwap) and swapped back if that combine is undone.
 */
import { db } from "../index";
import { sql } from "drizzle-orm";

/** Lower is plainer: no "-2" style ending first, then shorter, then older. */
export function slugRank(slug: string, id: number): [number, number, number] {
  return [/-\d+$/.test(slug) ? 1 : 0, slug.length, id];
}
export function plainestSlug<T extends { slug: string; id: number }>(pages: T[]): T {
  return [...pages].sort((a, b) => {
    const x = slugRank(a.slug, a.id);
    const y = slugRank(b.slug, b.id);
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  })[0]!;
}

type Kind = { entities: "organisations" | "people"; combines: "organisation_combines" | "person_combines" };
const KINDS: Record<"organisation" | "person", Kind> = {
  organisation: { entities: "organisations", combines: "organisation_combines" },
  person: { entities: "people", combines: "person_combines" },
};

export async function tidyKeptSlugs(kind: "organisation" | "person", opts: { dryRun?: boolean; log?: (s: string) => void } = {}) {
  const k = KINDS[kind];
  const rows = (await db.execute(
    sql.raw(`
    select c.id combine_id, c.kept_id, k.slug kept_slug, c.merged_id, m.slug merged_slug
    from ${k.combines} c join ${k.entities} k on k.id = c.kept_id join ${k.entities} m on m.id = c.merged_id
    where c.undone_at is null
      and not exists (select 1 from ${k.combines} x where x.merged_id = c.kept_id and x.undone_at is null)
    order by c.kept_id, c.id`),
  )).rows as { combine_id: number; kept_id: number; kept_slug: string; merged_id: number; merged_slug: string }[];
  const groups = new Map<number, typeof rows>();
  for (const r of rows) (groups.get(Number(r.kept_id)) ?? groups.set(Number(r.kept_id), []).get(Number(r.kept_id))!).push(r);
  const swaps: { from: string; to: string }[] = [];
  for (const [keptId, cs] of groups) {
    const keptSlug = cs[0]!.kept_slug;
    const best = plainestSlug([{ id: keptId, slug: keptSlug, combineId: 0 }, ...cs.map((c) => ({ id: Number(c.merged_id), slug: c.merged_slug, combineId: Number(c.combine_id) }))]);
    if (best.id === keptId) continue;
    swaps.push({ from: keptSlug, to: best.slug });
    if (opts.dryRun) continue;
    await db.transaction(async (tx) => {
      await tx.execute(sql.raw(`update ${k.entities} set slug = '__swap_${best.id}' where id = ${best.id}`));
      await tx.execute(sql`update ${sql.raw(k.entities)} set slug = ${best.slug} where id = ${keptId}`);
      await tx.execute(sql`update ${sql.raw(k.entities)} set slug = ${keptSlug} where id = ${best.id}`);
      await tx.execute(
        sql`update ${sql.raw(k.combines)} set moved = moved || jsonb_build_object('slugSwap', jsonb_build_object('kept', ${keptSlug}::text, 'merged', ${best.slug}::text))
            where id = ${best.combineId}`,
      );
    });
  }
  if (swaps.length) opts.log?.(`  ${swaps.length} kept ${kind} pages ${opts.dryRun ? "would take" : "took"} a plainer address (old addresses still work)`);
  return swaps;
}

/** Inside an undo: swap the addresses back if this combine swapped them and nothing has changed since. */
export async function undoSlugSwap(
  tx: { execute: (q: ReturnType<typeof sql>) => Promise<unknown> },
  kind: "organisation" | "person",
  keptId: number,
  mergedId: number,
  swap: { kept: string; merged: string } | undefined,
) {
  if (!swap) return;
  const t = KINDS[kind].entities;
  // Only when the kept page still has the address it took, and the folded-in page the one it gave.
  await tx.execute(sql`update ${sql.raw(t)} set slug = ${`__swap_${mergedId}`} where id = ${mergedId} and slug = ${swap.kept}
    and exists (select 1 from ${sql.raw(t)} where id = ${keptId} and slug = ${swap.merged})`);
  await tx.execute(sql`update ${sql.raw(t)} set slug = ${swap.kept} where id = ${keptId} and slug = ${swap.merged}
    and exists (select 1 from ${sql.raw(t)} where id = ${mergedId} and slug = ${`__swap_${mergedId}`})`);
  await tx.execute(sql`update ${sql.raw(t)} set slug = ${swap.merged} where id = ${mergedId} and slug = ${`__swap_${mergedId}`}`);
}
