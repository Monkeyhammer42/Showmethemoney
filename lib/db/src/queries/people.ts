import { db } from "../index";
import { people } from "../schema/people";
import { records } from "../schema/records";
import { sources } from "../schema/sources";
import { eq, sql, and, desc } from "drizzle-orm";
import { organisations } from "../schema/organisations";

export type PersonRecord = {
  id: number;
  title: string;
  recordType: string;
  date: string | null;
  amount: string | null;
  reviewStatus: string;
  directness: string;
  sourceId: number;
  sourceName: string;
};

export type PersonProfile = {
  id: number;
  name: string;
  slug: string;
  party: string | null;
  chamber: string | null;
  constituency: string | null;
  summaryStats: {
    totalRecords: number;
    totalDonations: number;
    totalInterests: number;
    totalTravel: number;
  };
  records: PersonRecord[];
};

export type PersonDonationInsight = {
  organisationId: number;
  organisationName: string;
  organisationSlug: string;
  donationCount: number;
  totalAmount: string; // decimal string
  hasInterest?: boolean;
  relationLabel?: string;
  volatilityLabel?: string; // v1: single vs recurring (time-distribution)
  evidenceBand?: "High" | "Medium" | "Low"; // v1: confidence heatmap label
};

export type PersonInsights = {
  personId: number;
  totalDonationAmount: string;
  topDonors: PersonDonationInsight[];
  biggestDonations: Array<{
    recordId: number;
    title: string;
    amount: string;
    date: string | null;
    organisationId: number | null;
    organisationName: string | null;
    organisationSlug: string | null;
    sourceId: number;
    sourceName: string;
  }>;
};

export async function getPersonProfilePageData(slug: string): Promise<PersonProfile | null> {
  const personRows = await db
    .select()
    .from(people)
    .where(eq(people.slug, slug))
    .limit(1);

  if (personRows.length === 0) return null;

  const person = personRows[0];

  const personRecords = await db
    .select({
      id: records.id,
      title: records.title,
      recordType: records.recordType,
      date: records.date,
      amount: records.amount,
      reviewStatus: records.reviewStatus,
      directness: records.directness,
      sourceId: sources.id,
      sourceName: sources.name,
    })
    .from(records)
    .innerJoin(sources, eq(records.sourceId, sources.id))
    .where(eq(records.personId, person.id))
    .orderBy(sql`${records.date} DESC NULLS LAST`);

  const totalDonations = personRecords.filter((r) => r.recordType === "donation").length;
  const totalInterests = personRecords.filter((r) => r.recordType === "interest").length;
  const totalTravel = personRecords.filter((r) => r.recordType === "travel").length;

  return {
    id: person.id,
    name: person.name,
    slug: person.slug,
    party: person.party,
    chamber: person.chamber,
    constituency: person.constituency,
    summaryStats: {
      totalRecords: personRecords.length,
      totalDonations,
      totalInterests,
      totalTravel,
    },
    records: personRecords.map((r) => ({
      ...r,
      date: r.date ? r.date.toISOString() : null,
    })),
  };
}

export async function getPersonInsights(slug: string): Promise<PersonInsights | null> {
  const personRows = await db
    .select({ id: people.id })
    .from(people)
    .where(eq(people.slug, slug))
    .limit(1);

  if (personRows.length === 0) return null;
  const personId = personRows[0].id;

  // Find which organisations also have declared interests with this person
  const interestOrgsRows = await db
    .select({
      organisationId: organisations.id,
    })
    .from(records)
    .innerJoin(organisations, eq(records.organisationId, organisations.id))
    .where(and(eq(records.personId, personId), eq(records.recordType, "interest")))
    .groupBy(organisations.id);

  const interestOrgIds = new Set<number>(interestOrgsRows.map((r) => r.organisationId));

  const topDonorsRows = await db
    .select({
      organisationId: organisations.id,
      organisationName: organisations.name,
      organisationSlug: organisations.slug,
      donationCount: sql<number>`count(${records.id})`.as("donationCount"),
      totalAmount: sql<string>`coalesce(sum(${records.amount}), 0)::text`.as("totalAmount"),
      distinctYearCount: sql<number>`count(distinct extract(year from ${records.date}))`.as("distinctYearCount"),
      evidenceHighCount: sql<number>`sum(case when ${records.confidenceBand} = 'high' and ${records.directness} = 'direct' then 1 else 0 end)`.as(
        "evidenceHighCount",
      ),
      evidenceMediumCount: sql<number>`sum(case when (${records.confidenceBand} = 'medium' and ${records.directness} = 'direct') or (${records.confidenceBand} = 'high' and ${records.directness} = 'inferred') then 1 else 0 end)`.as(
        "evidenceMediumCount",
      ),
    })
    .from(records)
    .innerJoin(organisations, eq(records.organisationId, organisations.id))
    .where(and(eq(records.personId, personId), eq(records.recordType, "donation")))
    .groupBy(organisations.id, organisations.name, organisations.slug)
    .orderBy(desc(sql`sum(${records.amount})`))
    .limit(10);

  const totalDonationAmount = topDonorsRows.reduce((acc, r) => acc + Number(r.totalAmount || 0), 0);

  const biggestDonationRows = await db
    .select({
      recordId: records.id,
      title: records.title,
      amount: sql<string>`coalesce(${records.amount}, 0)::text`.as("amount"),
      date: records.date,
      organisationId: organisations.id,
      organisationName: organisations.name,
      organisationSlug: organisations.slug,
      sourceId: sources.id,
      sourceName: sources.name,
    })
    .from(records)
    .innerJoin(sources, eq(records.sourceId, sources.id))
    .leftJoin(organisations, eq(records.organisationId, organisations.id))
    .where(and(eq(records.personId, personId), eq(records.recordType, "donation")))
    .orderBy(desc(records.amount))
    .limit(5);

  return {
    personId,
    totalDonationAmount: totalDonationAmount.toFixed(2),
    topDonors: topDonorsRows.map((r) => {
      const hasInterest = interestOrgIds.has(r.organisationId);
      const relationLabel = hasInterest
        ? "Donations and declared interests"
        : "Donations";
      const distinctYearCount = Number((r as any).distinctYearCount || 0);
      const volatilityLabel = distinctYearCount >= 2 ? "Recurring" : "Single instance";
      const evidenceHighCount = Number((r as any).evidenceHighCount || 0);
      const evidenceMediumCount = Number((r as any).evidenceMediumCount || 0);
      const evidenceLowCount = Math.max(0, r.donationCount - evidenceHighCount - evidenceMediumCount);
      const evidenceBand =
        evidenceHighCount >= evidenceMediumCount && evidenceHighCount >= evidenceLowCount
          ? "High"
          : evidenceMediumCount >= evidenceLowCount
            ? "Medium"
            : "Low";

      return {
        organisationId: r.organisationId,
        organisationName: r.organisationName,
        organisationSlug: r.organisationSlug,
        donationCount: r.donationCount,
        totalAmount: Number(r.totalAmount || 0).toFixed(2),
        hasInterest,
        relationLabel,
        volatilityLabel,
        evidenceBand,
      };
    }),
    biggestDonations: biggestDonationRows.map((r) => ({
      recordId: r.recordId,
      title: r.title,
      amount: Number(r.amount || 0).toFixed(2),
      date: r.date ? r.date.toISOString() : null,
      organisationId: r.organisationId ?? null,
      organisationName: r.organisationName ?? null,
      organisationSlug: r.organisationSlug ?? null,
      sourceId: r.sourceId,
      sourceName: r.sourceName,
    })),
  };
}
