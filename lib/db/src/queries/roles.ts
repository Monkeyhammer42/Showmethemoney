import { db } from "../index";
import { people } from "../schema/people";
import { personRoles, PERSON_ROLE_KIND_LABELS } from "../schema/person-roles";
import { sources } from "../schema/sources";
import { and, eq, sql, type SQL } from "drizzle-orm";

export type PersonRoleItem = {
  id: number;
  roleKind: string;
  roleKindLabel: string;
  title: string;
  detail: string | null;
  house: string | null;
  startDate: string | null;
  endDate: string | null;
  current: boolean;
  directness: "direct" | "inferred";
  sourceUrl: string | null;
  sourceId: number | null;
  sourceName: string | null;
};

/**
 * Roles held by a person. Optional date range keeps roles that OVERLAP the range
 * (a role from 2018 to now overlaps a 2020–2021 filter).
 */
export async function getPersonRoles(
  slug: string,
  opts: { from?: string; to?: string } = {},
): Promise<PersonRoleItem[] | null> {
  const [person] = await db.select({ id: people.id }).from(people).where(eq(people.slug, slug)).limit(1);
  if (!person) return null;
  const conds: SQL[] = [eq(personRoles.personId, person.id)];
  if (opts.from) conds.push(sql`(${personRoles.endDate} is null or ${personRoles.endDate} >= ${opts.from}::date)`);
  if (opts.to) conds.push(sql`(${personRoles.startDate} is null or ${personRoles.startDate} <= ${opts.to}::date)`);
  const rows = await db
    .select({
      id: personRoles.id,
      roleKind: personRoles.roleKind,
      title: personRoles.title,
      detail: personRoles.detail,
      house: personRoles.house,
      startDate: personRoles.startDate,
      endDate: personRoles.endDate,
      directness: personRoles.directness,
      sourceUrl: personRoles.sourceUrl,
      sourceId: personRoles.sourceId,
      sourceName: sources.name,
    })
    .from(personRoles)
    .leftJoin(sources, eq(personRoles.sourceId, sources.id))
    .where(and(...conds))
    .orderBy(sql`${personRoles.endDate} is not null`, sql`${personRoles.startDate} desc nulls last`, personRoles.title);
  return rows.map((r) => ({
    ...r,
    roleKindLabel: PERSON_ROLE_KIND_LABELS[r.roleKind] ?? r.roleKind,
    current: r.endDate == null,
  }));
}
