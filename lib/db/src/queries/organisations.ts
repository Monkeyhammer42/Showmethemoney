import { db } from "../index";
import { organisations } from "../schema/organisations";
import { records } from "../schema/records";
import { sources } from "../schema/sources";
import { eq, sql } from "drizzle-orm";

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
  records: OrganisationRecord[];
};

export async function getOrganisationProfilePageData(
  slug: string,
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

  const totalDonations = orgRecords.filter(
    (r) => r.recordType === "donation",
  ).length;
  const totalInterests = orgRecords.filter(
    (r) => r.recordType === "interest",
  ).length;
  const totalTravel = orgRecords.filter(
    (r) => r.recordType === "travel",
  ).length;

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
    records: orgRecords.map((r) => ({
      ...r,
      date: r.date ? r.date.toISOString() : null,
    })),
  };
}
