import { db } from "../index";
import { sql } from "drizzle-orm";

/** Older Commons register entries (2000 onwards) for one MP or naming one organisation. */
export type ArchivedEntry = {
  id: number;
  person: { name: string; slug: string | null } | null;
  memberName: string;
  memberMatchedBy: string | null;
  category: string;
  kind: string;
  text: string;
  firstSeen: string | null;
  lastSeen: string | null;
  amount: number | null;
  organisation: { name: string; slug: string } | null;
  orgNameInText: string | null;
};

const iso = (d: unknown) => {
  if (!d) return null;
  const x = d instanceof Date ? d : new Date(String(d));
  return Number.isNaN(x.getTime()) ? null : x.toISOString().slice(0, 10);
};

export async function hasArchivedInterests() {
  try {
    await db.execute(sql`select 1 from archived_interests limit 1`);
    return true;
  } catch {
    return false;
  }
}

export async function getArchivedInterests(type: "person" | "organisation", slug: string): Promise<{ entries: ArchivedEntry[] } | null> {
  const table = type === "person" ? sql`people` : sql`organisations`;
  const found = (await db.execute(sql`select id from ${table} where slug = ${slug} limit 1`)).rows[0] as any;
  if (!found) return null;
  if (!(await hasArchivedInterests())) return { entries: [] };
  const where = type === "person" ? sql`a.person_id = ${found.id}` : sql`a.organisation_id = ${found.id}`;
  const rows = (
    await db.execute(sql`
      select a.*, p.name as p_name, p.slug as p_slug, o.name as o_name, o.slug as o_slug
      from archived_interests a
      left join people p on p.id = a.person_id
      left join organisations o on o.id = a.organisation_id
      where ${where}
      order by a.first_seen desc nulls last, a.id
      limit 3000`)
  ).rows as any[];
  return {
    entries: rows.map((r) => ({
      id: Number(r.id),
      person: r.p_name ? { name: r.p_name, slug: r.p_slug } : null,
      memberName: r.member_name,
      memberMatchedBy: r.member_matched_by,
      category: r.category,
      kind: r.kind,
      text: r.text,
      firstSeen: iso(r.first_seen),
      lastSeen: iso(r.last_seen),
      amount: r.amount == null ? null : Number(r.amount),
      organisation: r.o_name ? { name: r.o_name, slug: r.o_slug } : null,
      orgNameInText: r.org_name_in_text,
    })),
  };
}
