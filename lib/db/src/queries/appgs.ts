import { db } from "../index";
import { appgs } from "../schema/appgs";
import { records } from "../schema/records";
import { organisations } from "../schema/organisations";
import { people } from "../schema/people";
import { eq, sql, and, desc, inArray, isNotNull } from "drizzle-orm";
import { APPROVED_STATUSES } from "./records";

export type AppgProfile = {
  id: number;
  name: string;
  slug: string;
  purpose: string | null;
  category: string | null;
};

export type AssociatedOrganisation = {
  organisationId: number;
  organisationName: string;
  organisationSlug: string;
  donationCount: number;
  interestCount: number;
  totalAmount: string;
  relationLabel: string;
  evidenceBand: "High" | "Medium" | "Low";
};

export type AppgLinkedPersonParliament = {
  personId: number;
  personName: string;
  personSlug: string;
  parliamentMemberId: number;
};

function normalizePersonNameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(rt|hon|honourable|mr|mrs|ms|miss|dr|prof|sir|dame|lord|lady|baroness|baron|mp)\b/g, " ")
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function getAppgProfilePageData(slug: string): Promise<AppgProfile | null> {
  const rows = await db.select().from(appgs).where(eq(appgs.slug, slug)).limit(1);
  if (rows.length === 0) return null;
  const a = rows[0];
  return {
    id: a.id,
    name: a.name,
    slug: a.slug,
    purpose: a.purpose ?? null,
    category: a.category ?? null,
  };
}

export async function getAppgAssociatedOrganisations(slug: string): Promise<{
  appgId: number;
  appgName: string;
  organisations: AssociatedOrganisation[];
} | null> {
  const appg = await getAppgProfilePageData(slug);
  if (!appg) return null;

  // People linked to this APPG via appg_officer/appg_support records.
  const linkedPeopleRows = await db
    .select({ personId: records.personId })
    .from(records)
    .where(
      and(
        eq(records.appgId, appg.id),
        inArray(records.recordType, ["appg_officer", "appg_support"]),
        isNotNull(records.personId),
        inArray(records.reviewStatus, APPROVED_STATUSES),
      ),
    )
    .groupBy(records.personId);

  const personIds = linkedPeopleRows.map((r) => r.personId).filter((id): id is number => id != null);
  if (personIds.length === 0) {
    return { appgId: appg.id, appgName: appg.name, organisations: [] };
  }

  // Organisations linked to those people via donation/interest records.
  const orgRows = await db
    .select({
      organisationId: organisations.id,
      organisationName: organisations.name,
      organisationSlug: organisations.slug,
      donationCount: sql<number>`sum(case when ${records.recordType} = 'donation' then 1 else 0 end)`.as(
        "donationCount",
      ),
      interestCount: sql<number>`sum(case when ${records.recordType} = 'interest' then 1 else 0 end)`.as(
        "interestCount",
      ),
      totalAmount: sql<string>`
        coalesce(
          sum(case when ${records.recordType} = 'donation' then ${records.amount} else 0 end),
          0
        )::text
      `.as("totalAmount"),
      evidenceHighCount: sql<number>`
        sum(
          case
            when ${records.confidenceBand} = 'high' and ${records.directness} = 'direct' then 1
            else 0
          end
        )
      `.as("evidenceHighCount"),
      evidenceMediumCount: sql<number>`
        sum(
          case
            when (${records.confidenceBand} = 'medium' and ${records.directness} = 'direct') or
                 (${records.confidenceBand} = 'high' and ${records.directness} = 'inferred')
            then 1
            else 0
          end
        )
      `.as("evidenceMediumCount"),
    })
    .from(records)
    .innerJoin(organisations, eq(records.organisationId, organisations.id))
    .where(
      and(
        inArray(records.personId, personIds),
        inArray(records.recordType, ["donation", "interest"]),
        isNotNull(records.organisationId),
        inArray(records.reviewStatus, APPROVED_STATUSES),
      ),
    )
    .groupBy(organisations.id, organisations.name, organisations.slug)
    .orderBy(desc(sql`sum(case when ${records.recordType} = 'donation' then ${records.amount} else 0 end)`))
    .limit(12);

  const organisationsOut: AssociatedOrganisation[] = orgRows.map((r) => {
    const donationCount = Number(r.donationCount ?? 0);
    const interestCount = Number(r.interestCount ?? 0);
    const evidenceHighCount = Number((r as any).evidenceHighCount ?? 0);
    const evidenceMediumCount = Number((r as any).evidenceMediumCount ?? 0);
    const totalRecords = donationCount + interestCount;
    const evidenceLowCount = Math.max(0, totalRecords - evidenceHighCount - evidenceMediumCount);

    const evidenceBand: "High" | "Medium" | "Low" =
      evidenceHighCount >= evidenceMediumCount && evidenceHighCount >= evidenceLowCount
        ? "High"
        : evidenceMediumCount >= evidenceLowCount
          ? "Medium"
          : "Low";

    const relationLabel = interestCount > 0 ? "Donations and declared interests" : "Donations";

    return {
      organisationId: r.organisationId,
      organisationName: r.organisationName,
      organisationSlug: r.organisationSlug,
      donationCount,
      interestCount,
      totalAmount: Number(r.totalAmount || 0).toFixed(2),
      relationLabel,
      evidenceBand,
    };
  });

  return { appgId: appg.id, appgName: appg.name, organisations: organisationsOut };
}

export async function getAppgLinkedPeopleParliament(slug: string): Promise<{
  appgId: number;
  appgName: string;
  people: AppgLinkedPersonParliament[];
} | null> {
  const appg = await getAppgProfilePageData(slug);
  if (!appg) return null;

  const rows = await db
    .select({
      personId: people.id,
      personName: people.name,
      personSlug: people.slug,
      parliamentMemberId: people.parliamentMemberId,
    })
    .from(records)
    .innerJoin(people, eq(records.personId, people.id))
    .where(
      and(
        eq(records.appgId, appg.id),
        inArray(records.recordType, ["appg_officer", "appg_support"]),
        isNotNull(records.personId),
        inArray(records.reviewStatus, APPROVED_STATUSES),
      ),
    )
    .groupBy(people.id, people.name, people.slug, people.parliamentMemberId);

  const resolved = rows
    .filter((r) => r.parliamentMemberId != null)
    .map((r) => ({
      personId: r.personId,
      personName: r.personName,
      personSlug: r.personSlug,
      parliamentMemberId: r.parliamentMemberId!,
    }));

  const unresolved = rows.filter((r) => r.parliamentMemberId == null);
  if (unresolved.length > 0) {
    const parliamentPeople = await db
      .select({
        personId: people.id,
        personName: people.name,
        personSlug: people.slug,
        parliamentMemberId: people.parliamentMemberId,
      })
      .from(people)
      .where(isNotNull(people.parliamentMemberId));

    const byNameKey = new Map<
      string,
      { personId: number; personName: string; personSlug: string; parliamentMemberId: number }
    >();
    for (const p of parliamentPeople) {
      if (p.parliamentMemberId == null) continue;
      const key = normalizePersonNameKey(p.personName);
      if (key && !byNameKey.has(key)) {
        byNameKey.set(key, {
          personId: p.personId,
          personName: p.personName,
          personSlug: p.personSlug,
          parliamentMemberId: p.parliamentMemberId,
        });
      }
    }

    for (const r of unresolved) {
      const key = normalizePersonNameKey(r.personName);
      const matched = key ? byNameKey.get(key) : undefined;
      if (matched) resolved.push(matched);
    }
  }

  const dedupedByParliamentId = new Map<number, AppgLinkedPersonParliament>();
  for (const p of resolved) {
    if (!dedupedByParliamentId.has(p.parliamentMemberId)) {
      dedupedByParliamentId.set(p.parliamentMemberId, p);
    }
  }

  return {
    appgId: appg.id,
    appgName: appg.name,
    people: [...dedupedByParliamentId.values()],
  };
}

