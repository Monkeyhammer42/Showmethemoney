/**
 * Fold one person page into another, without deleting anything, and undo it exactly.
 *
 * Only the duplicate checker calls this (see duplicateChecker.ts), and only for pairs that official
 * records show to be the same person. Pages carrying two different UK Parliament member numbers
 * are never combined.
 */
import { db } from "../index";
import { sql } from "drizzle-orm";
import { undoSlugSwap } from "./tidySlugs";

type Ex = { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };

/** Each column that points at a person, and how to move it. */
const MOVES: { key: string; table: string; col: string; where?: string; unique?: string[] }[] = [
  { key: "records.person_id", table: "records", col: "person_id" },
  { key: "archived_interests.person_id", table: "archived_interests", col: "person_id" },
  { key: "ch_person_matches.person_id", table: "ch_person_matches", col: "person_id" },
  { key: "committee_memberships.person_id", table: "committee_memberships", col: "person_id" },
  { key: "council_memberships.person_id", table: "council_memberships", col: "person_id" },
  { key: "person_roles.person_id", table: "person_roles", col: "person_id" },
  { key: "second_job_payments.person_id", table: "second_job_payments", col: "person_id" },
  { key: "speech_mentions.person_id", table: "speech_mentions", col: "person_id", unique: ["organisation_id", "contribution_ext_id"] },
  { key: "entity_identities.entity_id", table: "entity_identities", col: "entity_id", where: "entity_type = 'person' and identity_type <> 'people_slug'" },
  { key: "entity_links.from_entity_id", table: "entity_links", col: "from_entity_id", where: "from_entity_type = 'person'" },
  { key: "entity_links.to_entity_id", table: "entity_links", col: "to_entity_id", where: "to_entity_type = 'person'" },
  { key: "relationships.source_entity_id", table: "relationships", col: "source_entity_id", where: "source_entity_type = 'person'" },
  { key: "relationships.target_entity_id", table: "relationships", col: "target_entity_id", where: "target_entity_type = 'person'" },
];

async function tableExists(t: Ex, table: string) {
  const r = (await t.execute(sql`select to_regclass(${"public." + table}) is not null as ok`)).rows[0] as { ok: boolean };
  return !!r?.ok;
}

async function moveRows(t: Ex, fromId: number, toId: number) {
  fromId = Math.trunc(Number(fromId));
  toId = Math.trunc(Number(toId));
  const moves: typeof MOVES = [];
  for (const m of MOVES) if (await tableExists(t, m.table)) moves.push(m);
  const parts = moves.map((m, i) => {
    const extra = m.where ? ` and ${m.where}` : "";
    const clash = m.unique?.length
      ? ` and not exists (select 1 from ${m.table} x where x.${m.col} = ${toId} and ${m.unique.map((u) => `x.${u} is not distinct from t.${u}`).join(" and ")})`
      : "";
    return `m${i} as (update ${m.table} t set ${m.col} = ${toId} where t.${m.col} = ${fromId}${extra}${clash} returning t.id)`;
  });
  const cols = moves.map((_, i) => `(select coalesce(array_agg(id order by id), '{}') from m${i}) as m${i}`);
  const r = await t.execute(sql.raw(`with ${parts.join(", ")} select ${cols.join(", ")}`));
  const row = (r.rows[0] ?? {}) as Record<string, unknown>;
  const moved: Record<string, unknown> = {};
  moves.forEach((m, i) => {
    const ids = ((row[`m${i}`] as unknown[] | null) ?? []).map((x) => Number(x));
    if (ids.length) moved[m.key] = ids;
  });
  return moved;
}

type P = { id: number; parliament_member_id: number | null; party: string | null; chamber: string | null; constituency: string | null };

export async function combinePersonInto(keptId: number, mergedId: number, strength: "verified" | "inferred", reasons: string[]) {
  return db.transaction(async (tx) => {
    const t = tx as unknown as Ex;
    const ps = (await t.execute(sql`select id, parliament_member_id, party, chamber, constituency from people where id in (${keptId}, ${mergedId})`)).rows as P[];
    const k = ps.find((p) => Number(p.id) === keptId);
    const m = ps.find((p) => Number(p.id) === mergedId);
    if (!k || !m) throw new Error("Person not found");
    if (k.parliament_member_id != null && m.parliament_member_id != null && Number(k.parliament_member_id) !== Number(m.parliament_member_id)) {
      throw new Error("Different UK Parliament member numbers: not combined");
    }
    const already = (await t.execute(sql`select 1 from person_combines where merged_id in (${keptId}, ${mergedId}) and undone_at is null limit 1`)).rows;
    if (already.length) throw new Error("One of these pages is already folded into another");
    const moved = await moveRows(t, mergedId, keptId);
    // The kept page takes the folded-in page's details only where it has none (old values kept for undo).
    const before: Record<string, unknown> = {};
    for (const c of ["party", "chamber", "constituency"] as const) if (!k[c] && m[c]) before[c] = null;
    if (k.parliament_member_id == null && m.parliament_member_id != null) {
      before.parliament_member_id = null;
      before.merged_parliament_member_id = Number(m.parliament_member_id);
      await t.execute(sql`update people set parliament_member_id = null where id = ${mergedId}`);
    }
    if (Object.keys(before).length) {
      moved.keptFilled = before;
      await t.execute(sql`
        update people set party = coalesce(party, ${m.party}), chamber = coalesce(chamber, ${m.chamber}), constituency = coalesce(constituency, ${m.constituency}),
          parliament_member_id = coalesce(parliament_member_id, ${m.parliament_member_id}), updated_at = now()
        where id = ${keptId}`);
    }
    const r = (await t.execute(sql`
      insert into person_combines (merged_id, kept_id, strength, reasons, moved)
      values (${mergedId}, ${keptId}, ${strength}, ${JSON.stringify(reasons)}::jsonb, ${JSON.stringify(moved)}::jsonb) returning id`)).rows[0] as { id: number };
    await t.execute(sql`
      update entity_duplicate_suggestions set review_status = 'accepted', reviewed_by = 'duplicate checker', reviewed_at = now()
      where entity_type = 'person' and review_status = 'unreviewed'
        and entity_id_low = ${Math.min(keptId, mergedId)} and entity_id_high = ${Math.max(keptId, mergedId)}`);
    return Number(r.id);
  });
}

export async function undoPersonCombine(combineId: number, by: string) {
  return db.transaction(async (tx) => {
    const t = tx as unknown as Ex;
    const c = (await t.execute(sql`select * from person_combines where id = ${combineId} and undone_at is null`)).rows[0] as
      | { merged_id: number; kept_id: number; moved: Record<string, unknown> }
      | undefined;
    if (!c) throw new Error("Combine not found or already undone");
    const keptId = Number(c.kept_id);
    const mergedId = Number(c.merged_id);
    const later = (await t.execute(sql`select id from person_combines where kept_id = ${mergedId} and undone_at is null`)).rows;
    if (later.length) throw new Error("Undo the combines into this page first");
    for (const m of MOVES) {
      const ids = (c.moved[m.key] as number[] | undefined) ?? [];
      if (!ids.length) continue;
      await t.execute(
        sql`update ${sql.raw(m.table)} set ${sql.raw(m.col)} = ${mergedId} where ${sql.raw(m.col)} = ${keptId} and id in (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`,
      );
    }
    const fill = c.moved.keptFilled as Record<string, unknown> | undefined;
    if (fill) {
      for (const col of ["party", "chamber", "constituency"] as const) {
        if (col in fill) await t.execute(sql`update people set ${sql.raw(col)} = null where id = ${keptId}`);
      }
      if ("merged_parliament_member_id" in fill) {
        await t.execute(sql`update people set parliament_member_id = null where id = ${keptId}`);
        await t.execute(sql`update people set parliament_member_id = ${Number(fill.merged_parliament_member_id)} where id = ${mergedId}`);
      }
    }
    await undoSlugSwap(t, "person", keptId, mergedId, c.moved.slugSwap as { kept: string; merged: string } | undefined);
    await t.execute(sql`update person_combines set undone_at = now(), undone_by = ${by} where id = ${combineId}`);
    return { keptId, mergedId };
  });
}
