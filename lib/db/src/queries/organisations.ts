import { db } from "../index";
import { organisations } from "../schema/organisations";
import { records } from "../schema/records";
import { sources } from "../schema/sources";
import { interestDetails, travelDetails } from "../schema/record-details";
import { eq, sql, and, desc, inArray, count, ilike, or, isNotNull } from "drizzle-orm";
import { APPROVED_STATUSES } from "./records";
import { people } from "../schema/people";
import { extractAmountFromText } from "../extract-amount";
import { notFoldedId, keptOrganisationSlug } from "./combines";
import { getCompaniesHouseSnapshot, type CompaniesHouseProfileSnapshot } from "./companies-house-profile";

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
  personId: number | null;
  personName?: string | null;
  personSlug?: string | null;
};

export type OrganisationProfile = {
  id: number;
  name: string;
  slug: string;
  orgType: string | null;
  sector: string | null;
  companiesHouseId: string | null;
  /** Companies House officers / PSC / cached profile when a company number is set */
  companyProfile: CompaniesHouseProfileSnapshot | null;
  summaryStats: {
    totalRecords: number;
    totalDonations: number;
    totalInterests: number;
    totalTravel: number;
  };
  amountTotals?: { donations: number; publicFunds: number; contractsHeld: number; contractsAwarded: number; allRecordsListed: boolean };
  donationInsights?: {
    totalDonatedAmount: string;
    topRecipients: Array<{
      personId: number;
      personName: string;
      personSlug: string;
      parliamentMemberId?: number | null;
      donationCount: number;
      totalAmount: string;
      hasInterest?: boolean;
      relationLabel?: string;
      volatilityLabel?: string; // v1: single vs recurring (time-distribution)
      evidenceBand?: "High" | "Medium" | "Low"; // v1: confidence heatmap label
    }>;
  };
  records: OrganisationRecord[];
};

export async function listOrganisations(opts: { q?: string; limit?: number }) {
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
  const where = opts.q
    ? or(
        ilike(organisations.name, `%${opts.q}%`),
        ilike(organisations.orgType, `%${opts.q}%`),
        ilike(organisations.sector, `%${opts.q}%`),
      )
    : undefined;
  const rows = await db
    .select({ id: organisations.id, name: organisations.name, slug: organisations.slug, orgType: organisations.orgType, sector: organisations.sector })
    .from(organisations)
    .where(and(where ?? sql`1=1`, notFoldedId(organisations.id)))
    .orderBy(organisations.name)
    .limit(limit);
  return rows;
}

export async function getOrganisationProfilePageData(
  slug: string
): Promise<OrganisationProfile | null> {
  // A page folded into another page shows the page it was folded into (the website then moves to its address).
  const keptSlug = (await keptOrganisationSlug(slug)) ?? slug;
  const orgRows = await db
    .select()
    .from(organisations)
    .where(eq(organisations.slug, keptSlug))
    .limit(1);

  if (orgRows.length === 0) return null;

  const org = orgRows[0];

  const ORG_RECORDS_LIMIT = 500;
  const orgWhere = and(or(eq(records.organisationId, org.id), eq(records.recipientOrganisationId, org.id)), inArray(records.reviewStatus, APPROVED_STATUSES));
  const [statsRow, orgRecords] = await Promise.all([
    db
      .select({
        total: count(),
        donations: sql<number>`sum(case when ${records.recordType} = 'donation' then 1 else 0 end)`,
        interests: sql<number>`sum(case when ${records.recordType} = 'interest' then 1 else 0 end)`,
        travel: sql<number>`sum(case when ${records.recordType} = 'travel' then 1 else 0 end)`,
        donationAmount: sql<string>`coalesce(sum(case when ${records.recordType} = 'donation' and ${records.title} not like 'Public Funds from %' then ${records.amount} end), 0)::text`,
        publicFundsAmount: sql<string>`coalesce(sum(case when ${records.recordType} = 'donation' and ${records.title} like 'Public Funds from %' then ${records.amount} end), 0)::text`,
        contractHeld: sql<string>`coalesce(sum(case when ${records.recordType} = 'contract' and ${records.organisationId} = ${org.id} then ${records.amount} end), 0)::text`,
        contractAwarded: sql<string>`coalesce(sum(case when ${records.recordType} = 'contract' and ${records.organisationId} is distinct from ${org.id} then ${records.amount} end), 0)::text`,
      })
      .from(records)
      .where(orgWhere),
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
        personId: records.personId,
        personName: people.name,
        personSlug: people.slug,
        organisationId: records.organisationId,
      })
      .from(records)
      .innerJoin(sources, eq(records.sourceId, sources.id))
      .leftJoin(people, eq(records.personId, people.id))
      .leftJoin(interestDetails, eq(interestDetails.recordId, records.id))
      .leftJoin(travelDetails, eq(travelDetails.recordId, records.id))
      .where(orgWhere)
      .orderBy(sql`${records.date} DESC NULLS LAST`)
      .limit(ORG_RECORDS_LIMIT),
  ]);

  const s = statsRow[0];
  const totalDonations = Number(s?.donations ?? 0);
  const totalInterests = Number(s?.interests ?? 0);
  const totalTravel = Number(s?.travel ?? 0);
  const totalRecords = Number(s?.total ?? 0);

  const enrichedRecords = orgRecords.map((r) => {
    const row = r as {
      amount?: string | null;
      recordType: string;
      interestDescription?: string | null;
      summary?: string | null;
      travelCost?: string | null;
      personId: number | null;
      personName?: string | null;
      personSlug?: string | null;
    };
    const raw = r as Record<string, unknown>;
    const personIdRaw = raw.personId ?? raw.person_id;
    let personId: number | null = null;
    if (personIdRaw != null && personIdRaw !== "") {
      const n = typeof personIdRaw === "number" ? personIdRaw : Number(personIdRaw);
      if (Number.isFinite(n)) personId = n;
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
      interestDescription: row.recordType === "interest" ? row.interestDescription ?? row.summary : undefined,
      personId,
      personName: row.personName ?? null,
      personSlug: row.personSlug ?? null,
    };
  });

  // Find which people also have declared interests linked to this organisation
  const interestPeopleRows = await db
    .select({
      personId: people.id,
    })
    .from(records)
    .innerJoin(people, eq(records.personId, people.id))
    .where(and(eq(records.organisationId, org.id), eq(records.recordType, "interest"), inArray(records.reviewStatus, APPROVED_STATUSES)))
    .groupBy(people.id);

  const interestPersonIds = new Set<number>(interestPeopleRows.map((r) => r.personId));

  const topRecipientsRows = await db
    .select({
      personId: people.id,
      personName: people.name,
      personSlug: people.slug,
      parliamentMemberId: people.parliamentMemberId,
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
    .innerJoin(people, eq(records.personId, people.id))
    .where(and(eq(records.organisationId, org.id), eq(records.recordType, "donation"), inArray(records.reviewStatus, APPROVED_STATUSES)))
    .groupBy(people.id, people.name, people.slug, people.parliamentMemberId)
    // A–Z, never by amount (no rankings).
    .orderBy(people.name)
    .limit(50);

  const totalDonatedAmount = topRecipientsRows.reduce((acc, r) => acc + Number(r.totalAmount || 0), 0);

  const companyProfile =
    org.companiesHouseId?.trim()
      ? await getCompaniesHouseSnapshot(org.companiesHouseId)
      : null;

  return {
    id: org.id,
    name: org.name,
    slug: org.slug,
    orgType: org.orgType,
    sector: org.sector ?? null,
    companiesHouseId: org.companiesHouseId ?? null,
    companyProfile,
    summaryStats: {
      totalRecords,
      totalDonations,
      totalInterests,
      totalTravel,
    },
    /** Sums over every record, not only the ones listed on the page. Contracts are kept apart from donations. */
    amountTotals: {
      donations: Number(s?.donationAmount ?? 0),
      publicFunds: Number(s?.publicFundsAmount ?? 0),
      contractsHeld: Number(s?.contractHeld ?? 0),
      contractsAwarded: Number(s?.contractAwarded ?? 0),
      allRecordsListed: orgRecords.length < ORG_RECORDS_LIMIT,
    },
    donationInsights: {
      totalDonatedAmount: totalDonatedAmount.toFixed(2),
      topRecipients: topRecipientsRows.map((r) => {
        const hasInterest = interestPersonIds.has(r.personId);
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
          personId: r.personId,
          personName: r.personName,
          personSlug: r.personSlug,
          parliamentMemberId: r.parliamentMemberId ?? null,
          donationCount: r.donationCount,
          totalAmount: Number(r.totalAmount || 0).toFixed(2),
          hasInterest,
          relationLabel,
          volatilityLabel,
          evidenceBand,
        };
      }),
    },
    records: enrichedRecords,
  };
}

export type AbsenceSignalsPerson = {
  personId: number;
  personName: string;
  personSlug: string;
};

export type OrganisationAbsenceSignals = {
  organisationId: number;
  organisationName: string;
  recordType: string;
  majorityParty: string | null;
  majorityChamber: string | null;
  peerSetCount: number;
  observedCount: number;
  missingPeople: AbsenceSignalsPerson[];
};

/**
 * Absence Signals (simple peer heuristic):
 * - Peer set: people who share majority `party` + `chamber` with the people currently linked to this organisation
 * - Observed: peer people who have at least one canonical record of the given recordType linked to this org
 * - Missing: peers not observed
 */
export async function getOrganisationAbsenceSignals(opts: {
  organisationId: number;
  recordType: string;
  missingLimit?: number;
}): Promise<OrganisationAbsenceSignals | null> {
  const missingLimit = opts.missingLimit ?? 10;

  const orgRows = await db
    .select()
    .from(organisations)
    .where(eq(organisations.id, opts.organisationId))
    .limit(1);

  if (orgRows.length === 0) return null;
  const org = orgRows[0];

  // People currently linked to this org for the selected recordType
  const linkedPeopleRows = await db
    .select({
      personId: people.id,
      personName: people.name,
      personSlug: people.slug,
      party: people.party,
      chamber: people.chamber,
    })
    .from(records)
    .innerJoin(people, eq(records.personId, people.id))
    .where(
      and(
        eq(records.organisationId, org.id),
        eq(records.recordType, opts.recordType as any),
        eq(records.personId, people.id),
        inArray(records.reviewStatus, APPROVED_STATUSES),
      ),
    );

  const linkedPeopleUnique = Array.from(
    new Map(linkedPeopleRows.map((r) => [r.personId, r])).values(),
  );

  const partyCounts = new Map<string, number>();
  const chamberCounts = new Map<string, number>();
  for (const r of linkedPeopleUnique) {
    if (r.party) partyCounts.set(r.party, (partyCounts.get(r.party) ?? 0) + 1);
    if (r.chamber) chamberCounts.set(r.chamber, (chamberCounts.get(r.chamber) ?? 0) + 1);
  }

  const majorityParty =
    partyCounts.size === 0
      ? null
      : Array.from(partyCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const majorityChamber =
    chamberCounts.size === 0
      ? null
      : Array.from(chamberCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  if (!majorityParty || !majorityChamber) {
    return {
      organisationId: org.id,
      organisationName: org.name,
      recordType: opts.recordType,
      majorityParty,
      majorityChamber,
      peerSetCount: 0,
      observedCount: 0,
      missingPeople: [],
    };
  }

  // Peer set
  const peerPeopleRows = await db
    .select({
      personId: people.id,
      personName: people.name,
      personSlug: people.slug,
    })
    .from(people)
    .where(and(eq(people.party, majorityParty), eq(people.chamber, majorityChamber)));

  const peerPeople = peerPeopleRows;
  const peerSetCount = peerPeople.length;

  const observedPersonIds = new Set<number>(
    linkedPeopleUnique.map((r) => r.personId),
  );

  const missingPeople = peerPeople
    .filter((p) => !observedPersonIds.has(p.personId))
    .slice(0, missingLimit)
    .map((p) => ({
      personId: p.personId,
      personName: p.personName,
      personSlug: p.personSlug,
    }));

  const observedCount = peerPeople.filter((p) => observedPersonIds.has(p.personId)).length;

  return {
    organisationId: org.id,
    organisationName: org.name,
    recordType: opts.recordType,
    majorityParty,
    majorityChamber,
    peerSetCount,
    observedCount,
    missingPeople,
  };
}

/** Resolve organisation slug from UK Companies House company number (trimmed, no spaces). */
export async function getOrganisationSlugByCompaniesHouseId(companyNumberRaw: string): Promise<string | null> {
  const cn = companyNumberRaw.trim().replace(/\s+/g, "");
  if (!cn) return null;
  const rows = await db
    .select({ slug: organisations.slug })
    .from(organisations)
    .where(
      and(
        isNotNull(organisations.companiesHouseId),
        sql`trim(${organisations.companiesHouseId}) = ${cn}`,
      ),
    )
    .limit(1);
  return rows[0]?.slug ?? null;
}
