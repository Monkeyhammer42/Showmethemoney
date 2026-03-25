import { db } from "../index";
import { records } from "../schema/records";
import { people } from "../schema/people";
import { organisations } from "../schema/organisations";
import { sql, inArray, and, isNotNull, or } from "drizzle-orm";
import { APPROVED_STATUSES } from "./records";

export type CentralPerson = {
  personId: number;
  name: string;
  slug: string | null;
  connectionCount: number;
};

export type CentralOrganisation = {
  organisationId: number;
  name: string;
  slug: string | null;
  connectionCount: number;
};

/** People with most unique connections (donations, interests, travel, org links). */
export async function getCentralPeople(opts?: { limit?: number }): Promise<CentralPerson[]> {
  const limit = Math.min(50, Math.max(5, opts?.limit ?? 10));

  const rows = await db
    .select({
      personId: records.personId,
      connectionCount: sql<number>`count(distinct coalesce(${records.organisationId}::text, '') || '-' || coalesce(${records.appgId}::text, ''))`.as("connectionCount"),
    })
    .from(records)
    .where(
      and(
        isNotNull(records.personId),
        or(isNotNull(records.organisationId), isNotNull(records.appgId)),
        inArray(records.reviewStatus, APPROVED_STATUSES),
      ),
    )
    .groupBy(records.personId)
    .orderBy(sql`count(*) desc`)
    .limit(limit * 3); // over-fetch to join names

  const personIds = rows.map((r) => r.personId).filter((id): id is number => id != null);
  if (personIds.length === 0) return [];

  const peopleRows = await db
    .select({ id: people.id, name: people.name, slug: people.slug })
    .from(people)
    .where(inArray(people.id, personIds));

  const byId = new Map(peopleRows.map((p) => [p.id, p]));
  const result: CentralPerson[] = [];
  for (const r of rows.slice(0, limit)) {
    if (r.personId == null) continue;
    const p = byId.get(r.personId);
    if (p) {
      result.push({
        personId: r.personId,
        name: p.name,
        slug: p.slug,
        connectionCount: Number((r as { connectionCount?: number }).connectionCount ?? 0),
      });
    }
  }
  return result;
}

/** Organisations with most unique connections. */
export async function getCentralOrganisations(opts?: { limit?: number }): Promise<CentralOrganisation[]> {
  const limit = Math.min(50, Math.max(5, opts?.limit ?? 10));

  const rows = await db
    .select({
      organisationId: records.organisationId,
      connectionCount: sql<number>`count(distinct coalesce(${records.personId}::text, '') || '-' || coalesce(${records.appgId}::text, ''))`.as("connectionCount"),
    })
    .from(records)
    .where(
      and(
        isNotNull(records.organisationId),
        or(isNotNull(records.personId), isNotNull(records.appgId)),
        inArray(records.reviewStatus, APPROVED_STATUSES),
      ),
    )
    .groupBy(records.organisationId)
    .orderBy(sql`count(*) desc`)
    .limit(limit * 3);

  const orgIds = rows.map((r) => r.organisationId).filter((id): id is number => id != null);
  if (orgIds.length === 0) return [];

  const orgRows = await db
    .select({ id: organisations.id, name: organisations.name, slug: organisations.slug })
    .from(organisations)
    .where(inArray(organisations.id, orgIds));

  const byId = new Map(orgRows.map((o) => [o.id, o]));
  const result: CentralOrganisation[] = [];
  for (const r of rows.slice(0, limit)) {
    if (r.organisationId == null) continue;
    const o = byId.get(r.organisationId);
    if (o) {
      result.push({
        organisationId: r.organisationId,
        name: o.name,
        slug: o.slug,
        connectionCount: Number((r as { connectionCount?: number }).connectionCount ?? 0),
      });
    }
  }
  return result;
}

/** Check if person is in top N by connection count (for badge). */
export async function isPersonHighlyConnected(personId: number, topN: number = 20): Promise<boolean> {
  const central = await getCentralPeople({ limit: topN });
  return central.some((p) => p.personId === personId);
}

/** Check if organisation is in top N by connection count. */
export async function isOrganisationHighlyConnected(organisationId: number, topN: number = 20): Promise<boolean> {
  const central = await getCentralOrganisations({ limit: topN });
  return central.some((o) => o.organisationId === organisationId);
}
