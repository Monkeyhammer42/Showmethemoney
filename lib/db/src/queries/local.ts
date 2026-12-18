import { db } from "../index";
import {
  councils,
  wards,
  councilMemberships,
  committees,
  committeeMemberships,
  planningApplications,
  people,
} from "../schema";
import { and, eq, ilike, isNull, or, sql } from "drizzle-orm";

/** Current membership: open-ended or date range contains today */
function membershipActiveCondition() {
  const today = sql`CURRENT_DATE`;
  return and(
    or(isNull(councilMemberships.validFrom), sql`${councilMemberships.validFrom} <= ${today}`),
    or(isNull(councilMemberships.validTo), sql`${councilMemberships.validTo} >= ${today}`),
  );
}

export async function listCouncils(opts: { q?: string; limit?: number; offset?: number }) {
  const lim = Math.min(Math.max(opts.limit ?? 50, 1), 100);
  const offset = Math.max(opts.offset ?? 0, 0);
  const q = opts.q?.trim();
  const where = q
    ? (() => {
        const pattern = `%${q.replace(/[%_\\]/g, "")}%`;
        return or(ilike(councils.name, pattern), ilike(councils.slug, pattern));
      })()
    : undefined;
  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(councils).where(where);
  const rows = await db
    .select({
      id: councils.id,
      slug: councils.slug,
      name: councils.name,
      country: councils.country,
      tier: councils.tier,
    })
    .from(councils)
    .where(where)
    .orderBy(councils.name)
    .limit(lim)
    .offset(offset);
  return { councils: rows, total };
}

export async function getCouncilBySlug(slug: string) {
  const rows = await db.select().from(councils).where(eq(councils.slug, slug)).limit(1);
  return rows[0] ?? null;
}

export async function getCouncilById(id: number) {
  const rows = await db.select().from(councils).where(eq(councils.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function getCouncilWards(councilId: number) {
  return db
    .select({
      id: wards.id,
      slug: wards.slug,
      name: wards.name,
      gssCode: wards.gssCode,
    })
    .from(wards)
    .where(eq(wards.councilId, councilId))
    .orderBy(wards.name);
}

export async function getCouncilCurrentMembers(councilId: number) {
  return db
    .select({
      personId: people.id,
      slug: people.slug,
      name: people.name,
      party: councilMemberships.party,
      role: councilMemberships.role,
      wardSlug: wards.slug,
      wardName: wards.name,
    })
    .from(councilMemberships)
    .innerJoin(people, eq(people.id, councilMemberships.personId))
    .leftJoin(wards, eq(wards.id, councilMemberships.wardId))
    .where(and(eq(councilMemberships.councilId, councilId), membershipActiveCondition()))
    .orderBy(people.name);
}

export async function getCouncilCommittees(councilId: number) {
  return db
    .select({
      id: committees.id,
      slug: committees.slug,
      name: committees.name,
      committeeType: committees.committeeType,
    })
    .from(committees)
    .where(eq(committees.councilId, councilId))
    .orderBy(committees.name);
}

export async function getCommitteeMembers(committeeId: number) {
  return db
    .select({
      personId: people.id,
      slug: people.slug,
      name: people.name,
      role: committeeMemberships.role,
    })
    .from(committeeMemberships)
    .innerJoin(people, eq(people.id, committeeMemberships.personId))
    .where(
      and(
        eq(committeeMemberships.committeeId, committeeId),
        or(isNull(committeeMemberships.validTo), sql`${committeeMemberships.validTo} >= CURRENT_DATE`),
        or(isNull(committeeMemberships.validFrom), sql`${committeeMemberships.validFrom} <= CURRENT_DATE`),
      ),
    )
    .orderBy(people.name);
}

export async function getCouncilPlanningApplications(councilId: number, limit = 25) {
  return db
    .select({
      id: planningApplications.id,
      reference: planningApplications.reference,
      title: planningApplications.title,
      status: planningApplications.status,
      applicantRaw: planningApplications.applicantRaw,
      organisationId: planningApplications.organisationId,
      decidedAt: planningApplications.decidedAt,
      sourceUrl: planningApplications.sourceUrl,
    })
    .from(planningApplications)
    .where(eq(planningApplications.councilId, councilId))
    .orderBy(sql`${planningApplications.createdAt} DESC`)
    .limit(Math.min(limit, 100));
}

export async function getPlanningApplicationById(id: number) {
  const rows = await db.select().from(planningApplications).where(eq(planningApplications.id, id)).limit(1);
  return rows[0] ?? null;
}

/** Councils and roles for a person (current memberships only). */
export async function getPersonCouncilMemberships(personId: number) {
  const rows = await db
    .select({
      councilId: councils.id,
      councilSlug: councils.slug,
      councilName: councils.name,
      role: councilMemberships.role,
      party: councilMemberships.party,
      wardName: wards.name,
      wardSlug: wards.slug,
    })
    .from(councilMemberships)
    .innerJoin(councils, eq(councils.id, councilMemberships.councilId))
    .leftJoin(wards, eq(wards.id, councilMemberships.wardId))
    .where(and(eq(councilMemberships.personId, personId), membershipActiveCondition()))
    .orderBy(councils.name);

  return rows;
}

/** Committee roles for a person (current). */
export async function getPersonCommitteeRoles(personId: number) {
  const rows = await db
    .select({
      committeeId: committees.id,
      committeeName: committees.name,
      committeeSlug: committees.slug,
      councilId: committees.councilId,
      councilSlug: councils.slug,
      councilName: councils.name,
      role: committeeMemberships.role,
    })
    .from(committeeMemberships)
    .innerJoin(committees, eq(committees.id, committeeMemberships.committeeId))
    .innerJoin(councils, eq(councils.id, committees.councilId))
    .where(
      and(
        eq(committeeMemberships.personId, personId),
        or(isNull(committeeMemberships.validTo), sql`${committeeMemberships.validTo} >= CURRENT_DATE`),
        or(isNull(committeeMemberships.validFrom), sql`${committeeMemberships.validFrom} <= CURRENT_DATE`),
      ),
    )
    .orderBy(councils.name, committees.name);

  return rows;
}

/** Planning applications where this organisation is the linked applicant. */
export async function getPlanningApplicationsByOrganisationId(orgId: number, limit = 20) {
  const rows = await db
    .select({
      id: planningApplications.id,
      reference: planningApplications.reference,
      title: planningApplications.title,
      status: planningApplications.status,
      councilId: councils.id,
      councilSlug: councils.slug,
      councilName: councils.name,
    })
    .from(planningApplications)
    .innerJoin(councils, eq(councils.id, planningApplications.councilId))
    .where(eq(planningApplications.organisationId, orgId))
    .orderBy(sql`${planningApplications.createdAt} DESC`)
    .limit(Math.min(limit, 100));

  return rows;
}

export async function listPlanningApplicationsAcrossCouncils(opts: {
  councilSlug?: string;
  status?: string;
  limit?: number;
}) {
  const lim = Math.min(opts.limit ?? 50, 100);
  const conditions = [];
  if (opts.councilSlug) conditions.push(eq(councils.slug, opts.councilSlug));
  if (opts.status) conditions.push(eq(planningApplications.status, opts.status));
  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  return db
    .select({
      id: planningApplications.id,
      reference: planningApplications.reference,
      title: planningApplications.title,
      status: planningApplications.status,
      applicantRaw: planningApplications.applicantRaw,
      decidedAt: planningApplications.decidedAt,
      councilId: councils.id,
      councilSlug: councils.slug,
      councilName: councils.name,
    })
    .from(planningApplications)
    .innerJoin(councils, eq(councils.id, planningApplications.councilId))
    .where(whereClause ?? sql`1=1`)
    .orderBy(sql`${planningApplications.createdAt} DESC`)
    .limit(lim);
}

export async function getCouncilDetailForApi(slug: string) {
  const council = await getCouncilBySlug(slug);
  if (!council) return null;
  const [wardList, members, committeeList, planning] = await Promise.all([
    getCouncilWards(council.id),
    getCouncilCurrentMembers(council.id),
    getCouncilCommittees(council.id),
    getCouncilPlanningApplications(council.id, 10),
  ]);
  return {
    council: {
      id: council.id,
      slug: council.slug,
      name: council.name,
      country: council.country,
      tier: council.tier,
      gssCode: council.gssCode,
      websiteUrl: council.websiteUrl,
    },
    wards: wardList,
    members,
    committees: committeeList,
    planningTeaser: planning,
  };
}
