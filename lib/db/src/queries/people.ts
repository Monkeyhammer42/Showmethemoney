import { db } from "../index";
import { people } from "../schema/people";
import { records } from "../schema/records";
import { sources } from "../schema/sources";
import { interestDetails, travelDetails } from "../schema/record-details";
import { eq, sql, and, desc, inArray, count, ilike, or } from "drizzle-orm";
import { APPROVED_STATUSES } from "./records";
import { organisations } from "../schema/organisations";
import { extractAmountFromText } from "../extract-amount";
import { notFoldedPersonId } from "./combines";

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
  interestDescription?: string;
  /** When the record is tied to an organisation (e.g. shareholding, employment), link targets */
  organisationId?: number | null;
  organisationName?: string | null;
  organisationSlug?: string | null;
  interestType?: string | null;
};

export type PersonProfile = {
  id: number;
  name: string;
  slug: string;
  party: string | null;
  chamber: string | null;
  constituency: string | null;
  parliamentMemberId: number | null;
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
  recordCount: number; // donations + interests with amounts
  totalAmount: string; // decimal string (donations + interest amounts)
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

export async function listPeople(opts: { q?: string; limit?: number }) {
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
  const where = opts.q
    ? or(
        ilike(people.name, `%${opts.q}%`),
        ilike(people.party, `%${opts.q}%`),
        ilike(people.constituency, `%${opts.q}%`),
      )
    : undefined;
  const rows = await db
    .select({ id: people.id, name: people.name, slug: people.slug, party: people.party, chamber: people.chamber })
    .from(people)
    .where(and(where ?? sql`1=1`, notFoldedPersonId(people.id)))
    .orderBy(people.name)
    .limit(limit);
  return rows;
}

export async function getPersonProfilePageData(slug: string): Promise<PersonProfile | null> {
  const personRows = await db
    .select()
    .from(people)
    .where(eq(people.slug, slug))
    .limit(1);

  if (personRows.length === 0) return null;

  const person = personRows[0];

  const PERSON_RECORDS_LIMIT = 500;
  const personWhere = and(eq(records.personId, person.id), inArray(records.reviewStatus, APPROVED_STATUSES));
  const [statsRow, personRecords] = await Promise.all([
    db
      .select({
        total: count(),
        donations: sql<number>`sum(case when ${records.recordType} = 'donation' then 1 else 0 end)`,
        interests: sql<number>`sum(case when ${records.recordType} = 'interest' then 1 else 0 end)`,
        travel: sql<number>`sum(case when ${records.recordType} = 'travel' then 1 else 0 end)`,
      })
      .from(records)
      .where(personWhere),
    db
    .select({
      id: records.id,
      title: records.title,
      summary: records.summary,
      recordType: records.recordType,
      date: records.date,
      amount: records.amount,
      reviewStatus: records.reviewStatus,
      directness: records.directness,
      sourceId: sources.id,
      sourceName: sources.name,
      interestDescription: interestDetails.description,
      travelCost: travelDetails.cost,
      organisationId: records.organisationId,
      organisationName: organisations.name,
      organisationSlug: organisations.slug,
    })
    .from(records)
    .innerJoin(sources, eq(records.sourceId, sources.id))
    .leftJoin(organisations, eq(records.organisationId, organisations.id))
    .leftJoin(interestDetails, eq(interestDetails.recordId, records.id))
    .leftJoin(travelDetails, eq(travelDetails.recordId, records.id))
    .where(personWhere)
    .orderBy(sql`${records.date} DESC NULLS LAST`)
    .limit(PERSON_RECORDS_LIMIT),
  ]);

  const s = statsRow[0];
  const totalDonations = Number(s?.donations ?? 0);
  const totalInterests = Number(s?.interests ?? 0);
  const totalTravel = Number(s?.travel ?? 0);
  const totalRecords = Number(s?.total ?? 0);

  const enrichedRecords = personRecords.map((r) => {
    const row = r as {
      amount?: string | null;
      recordType: string;
      interestDescription?: string | null;
      interestType?: string | null;
      summary?: string | null;
      travelCost?: string | null;
      organisationId?: number | null;
      organisationName?: string | null;
      organisationSlug?: string | null;
    };
    const raw = r as Record<string, unknown>;
    const orgIdRaw = raw.organisationId ?? raw.organisation_id;
    let organisationId: number | null = null;
    if (orgIdRaw != null && orgIdRaw !== "") {
      const n = typeof orgIdRaw === "number" ? orgIdRaw : Number(orgIdRaw);
      if (Number.isFinite(n)) organisationId = n;
    }
    const fromDesc = row.recordType === "interest" && row.interestDescription
      ? extractAmountFromText(row.interestDescription)
      : null;
    const fromSummary = row.recordType === "interest" && row.summary ? extractAmountFromText(row.summary) : null;
    const fromTravelCost = row.recordType === "travel" && row.travelCost ? row.travelCost : null;
    const effectiveAmount =
      row.amount ?? fromDesc ?? fromSummary ?? fromTravelCost;
    return {
      id: r.id,
      title: r.title,
      recordType: r.recordType,
      date: r.date ? r.date.toISOString() : null,
      amount: effectiveAmount,
      reviewStatus: r.reviewStatus,
      directness: r.directness,
      sourceId: r.sourceId,
      sourceName: r.sourceName,
      // Include description for client-side amount extraction fallback (when server extraction misses)
      interestDescription:
        row.recordType === "interest" ? (row.interestDescription ?? row.summary ?? undefined) : undefined,
      organisationId,
      organisationName: row.organisationName ?? null,
      organisationSlug: row.organisationSlug ?? null,
      interestType: row.recordType === "interest" ? row.interestType ?? null : null,
    };
  });

  return {
    id: person.id,
    name: person.name,
    slug: person.slug,
    party: person.party,
    chamber: person.chamber,
    constituency: person.constituency,
    parliamentMemberId: person.parliamentMemberId ?? null,
    summaryStats: {
      totalRecords,
      totalDonations,
      totalInterests,
      totalTravel,
    },
    records: enrichedRecords,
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

  // Combined financial links: donations + interests + travel with monetary values, per organisation
  const topDonorsRows = await db
    .select({
      organisationId: organisations.id,
      organisationName: organisations.name,
      organisationSlug: organisations.slug,
      donationCount: sql<number>`sum(case when ${records.recordType} = 'donation' then 1 else 0 end)`.as("donationCount"),
      interestCount: sql<number>`sum(case when ${records.recordType} = 'interest' then 1 else 0 end)`.as("interestCount"),
      travelCount: sql<number>`sum(case when ${records.recordType} = 'travel' then 1 else 0 end)`.as("travelCount"),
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
    .where(
      and(
        eq(records.personId, personId),
        sql`${records.recordType} IN ('donation', 'interest', 'travel')`,
        inArray(records.reviewStatus, APPROVED_STATUSES),
        sql`(
          ${records.recordType} = 'donation'
          OR ${records.amount} IS NOT NULL
          OR (${records.recordType} IN ('interest', 'travel') AND ${records.organisationId} IS NOT NULL)
        )`,
      ),
    )
    .groupBy(organisations.id, organisations.name, organisations.slug)
    .having(
      sql`coalesce(sum(${records.amount}), 0) > 0 OR sum(case when ${records.recordType} IN ('interest', 'travel') then 1 else 0 end) > 0`,
    )
    // Alphabetical — organisations are never ranked by amount.
    .orderBy(organisations.name)
    .limit(50);

  const totalDonationAmount = topDonorsRows.reduce((acc, r) => acc + Number(r.totalAmount || 0), 0);

  const interestOrgIds = new Set(
    topDonorsRows
      .filter((r) => Number((r as { interestCount?: number }).interestCount || 0) > 0)
      .map((r) => r.organisationId),
  );

  const travelOrgIds = new Set(
    topDonorsRows
      .filter((r) => Number((r as { travelCount?: number }).travelCount || 0) > 0)
      .map((r) => r.organisationId),
  );

  const biggestDonationRows = await db
    .select({
      recordId: records.id,
      title: records.title,
      recordType: records.recordType,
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
    .where(
      and(
        eq(records.personId, personId),
        sql`${records.recordType} IN ('donation', 'interest', 'travel')`,
        inArray(records.reviewStatus, APPROVED_STATUSES),
        sql`${records.amount} IS NOT NULL AND ${records.amount}::numeric > 0`,
      ),
    )
    // Most recent first — never ordered by amount.
    .orderBy(sql`${records.date} DESC NULLS LAST`, desc(records.id))
    .limit(5);

  return {
    personId,
    totalDonationAmount: totalDonationAmount.toFixed(2),
    topDonors: topDonorsRows.map((r) => {
      const hasInterest = interestOrgIds.has(r.organisationId);
      const distinctYearCount = Number((r as any).distinctYearCount || 0);
      const volatilityLabel = distinctYearCount >= 2 ? "Recurring" : "Single instance";
      const evidenceHighCount = Number((r as any).evidenceHighCount || 0);
      const evidenceMediumCount = Number((r as any).evidenceMediumCount || 0);
      const donationCount = Number(r.donationCount || 0);
      const interestCount = Number((r as { interestCount?: number }).interestCount || 0);
      const travelCount = Number((r as { travelCount?: number }).travelCount || 0);
      const relationLabel =
        donationCount === 0 && interestCount > 0
          ? "Declared interests"
          : hasInterest
            ? "Donations and declared interests"
            : "Donations";
      const recordCount = donationCount + interestCount + travelCount;
      const evidenceLowCount = Math.max(0, recordCount - evidenceHighCount - evidenceMediumCount);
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
        donationCount,
        recordCount,
        totalAmount: Number(r.totalAmount || 0).toFixed(2),
        hasInterest: interestCount > 0,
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
