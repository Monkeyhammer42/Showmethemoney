import { db } from "../index";
import { organisations } from "../schema/organisations";
import { records } from "../schema/records";
import { sources } from "../schema/sources";
import { eq, sql, and, desc } from "drizzle-orm";
import { people } from "../schema/people";

export type OrganisationRecord = {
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

export type OrganisationProfile = {
  id: number;
  name: string;
  slug: string;
  orgType: string | null;
  summaryStats: {
    totalRecords: number;
    totalDonations: number;
    totalInterests: number;
    totalTravel: number;
  };
  donationInsights?: {
    totalDonatedAmount: string;
    topRecipients: Array<{
      personId: number;
      personName: string;
      personSlug: string;
      donationCount: number;
      totalAmount: string;
      hasInterest?: boolean;
      relationLabel?: string;
    }>;
  };
  records: OrganisationRecord[];
};

export async function getOrganisationProfilePageData(
  slug: string
): Promise<OrganisationProfile | null> {
  const orgRows = await db
    .select()
    .from(organisations)
    .where(eq(organisations.slug, slug))
    .limit(1);

  if (orgRows.length === 0) return null;

  const org = orgRows[0];

  const orgRecords = await db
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
    .where(eq(records.organisationId, org.id))
    .orderBy(sql`${records.date} DESC NULLS LAST`);

  const totalDonations = orgRecords.filter((r) => r.recordType === "donation").length;
  const totalInterests = orgRecords.filter((r) => r.recordType === "interest").length;
  const totalTravel = orgRecords.filter((r) => r.recordType === "travel").length;

  // Find which people also have declared interests linked to this organisation
  const interestPeopleRows = await db
    .select({
      personId: people.id,
    })
    .from(records)
    .innerJoin(people, eq(records.personId, people.id))
    .where(and(eq(records.organisationId, org.id), eq(records.recordType, "interest")))
    .groupBy(people.id);

  const interestPersonIds = new Set<number>(interestPeopleRows.map((r) => r.personId));

  const topRecipientsRows = await db
    .select({
      personId: people.id,
      personName: people.name,
      personSlug: people.slug,
      donationCount: sql<number>`count(${records.id})`.as("donationCount"),
      totalAmount: sql<string>`coalesce(sum(${records.amount}), 0)::text`.as("totalAmount"),
    })
    .from(records)
    .innerJoin(people, eq(records.personId, people.id))
    .where(and(eq(records.organisationId, org.id), eq(records.recordType, "donation")))
    .groupBy(people.id, people.name, people.slug)
    .orderBy(desc(sql`sum(${records.amount})`))
    .limit(10);

  const totalDonatedAmount = topRecipientsRows.reduce((acc, r) => acc + Number(r.totalAmount || 0), 0);

  return {
    id: org.id,
    name: org.name,
    slug: org.slug,
    orgType: org.orgType,
    summaryStats: {
      totalRecords: orgRecords.length,
      totalDonations,
      totalInterests,
      totalTravel,
    },
    donationInsights: {
      totalDonatedAmount: totalDonatedAmount.toFixed(2),
      topRecipients: topRecipientsRows.map((r) => {
        const hasInterest = interestPersonIds.has(r.personId);
        const relationLabel = hasInterest
          ? "Donations and declared interests"
          : "Donations";

        return {
          personId: r.personId,
          personName: r.personName,
          personSlug: r.personSlug,
          donationCount: r.donationCount,
          totalAmount: Number(r.totalAmount || 0).toFixed(2),
          hasInterest,
          relationLabel,
        };
      }),
    },
    records: orgRecords.map((r) => ({
      ...r,
      date: r.date ? r.date.toISOString() : null,
    })),
  };
}
