import { db } from "../index";
import { records } from "../schema/records";
import { sources } from "../schema/sources";
import { people } from "../schema/people";
import { organisations } from "../schema/organisations";
import { appgs } from "../schema/appgs";
import { donationDetails } from "../schema/record-details";
import { interestDetails } from "../schema/record-details";
import { travelDetails } from "../schema/record-details";
import { appgOfficerDetails, appgSupportDetails } from "../schema/record-details";
import { extractAmountFromText } from "../extract-amount";
import { relationships } from "../schema/relationships";
import { ingestionRunItems } from "../schema/ingestion";
import { eq, sql, and, or, count, inArray, desc, gte, lte, ilike } from "drizzle-orm";
import { sourceRecordsRaw } from "../schema/sources";
import { stripDeregistered } from "../ingestion/nameKeys";
import { notFolded } from "./combines";

type RecordType = typeof records.recordType.enumValues[number];
type ReviewStatus = typeof records.reviewStatus.enumValues[number];
type Directness = typeof records.directness.enumValues[number];

export type RecordSummary = {
  id: number;
  title: string;
  recordType: string;
  date: string | null;
  reviewStatus: string;
  directness: string;
  entityName: string | null;
  entitySlug: string | null;
  entityType: string | null;
  /** True if record.personId is set (donations often also have organisationId). */
  linksPerson: boolean;
  linksOrganisation: boolean;
  linksAppg: boolean;
  amount: string | null;
  sourceName: string | null;
  sourceId: number | null;
};

export type RecordsIndexResult = {
  records: RecordSummary[];
  total: number;
  page: number;
  limit: number;
  amountTotals?: { recordType: string; total: number; withAmount: number; records: number }[];
};

export async function getRecordsIndex(opts: {
  recordType?: string;
  reviewStatus?: string;
  directness?: string;
  amountMin?: number;
  amountMax?: number;
  dateFrom?: string;
  dateTo?: string;
  sector?: string;
  party?: string;
  page?: number;
  limit?: number;
}): Promise<RecordsIndexResult> {
  const page = opts.page ?? 1;
  const limit = opts.limit ?? 20;
  const offset = (page - 1) * limit;

  const conditions = [];
  if (opts.recordType) conditions.push(eq(records.recordType, opts.recordType as RecordType));
  // Public lists never show unreviewed or disputed rows.
  conditions.push(inArray(records.reviewStatus, APPROVED_STATUSES));
  if (opts.reviewStatus) conditions.push(eq(records.reviewStatus, opts.reviewStatus as ReviewStatus));
  if (opts.directness) conditions.push(eq(records.directness, opts.directness as Directness));
  if (opts.amountMin != null) conditions.push(sql`(COALESCE(CAST(${records.amount} AS NUMERIC), 0) >= ${opts.amountMin})`);
  if (opts.amountMax != null) conditions.push(sql`(COALESCE(CAST(${records.amount} AS NUMERIC), 999999999) <= ${opts.amountMax})`);
  if (opts.dateFrom) conditions.push(gte(records.date, new Date(opts.dateFrom)));
  if (opts.dateTo) conditions.push(lte(records.date, new Date(opts.dateTo)));
  if (opts.sector) conditions.push(eq(organisations.sector, opts.sector));
  if (opts.party)
    // A party with an earlier, de-registered registration of the same name counts as one choice: both registrations.
    conditions.push(sql`${records.recipientOrganisationId} in (
      select o2.id from organisations o1 join organisations o2
        on o2.id = o1.id or (o2.org_type ilike '%political party%' and o1.org_type ilike '%political party%'
          and lower(regexp_replace(o2.name, ${DEREGISTERED_RE}, '', 'i')) = lower(regexp_replace(o1.name, ${DEREGISTERED_RE}, '', 'i')))
      where o1.slug = ${opts.party})`);

  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const baseSelect = {
    id: records.id,
    title: records.title,
    summary: records.summary,
    recordType: records.recordType,
    date: records.date,
    reviewStatus: records.reviewStatus,
    directness: records.directness,
    amount: records.amount,
    sourceId: sources.id,
    sourceName: sources.name,
    personId: records.personId,
    organisationId: records.organisationId,
    recipientOrganisationId: records.recipientOrganisationId,
    appgId: records.appgId,
    interestDescription: interestDetails.description,
    travelCost: travelDetails.cost,
  };

  const rowsQueryNoSector = db
    .select(baseSelect)
    .from(records)
    .innerJoin(sources, eq(records.sourceId, sources.id))
    .leftJoin(interestDetails, eq(interestDetails.recordId, records.id))
    .leftJoin(travelDetails, eq(travelDetails.recordId, records.id))
    .where(where ?? sql`1=1`)
    .orderBy(sql`${records.date} DESC NULLS LAST`)
    .limit(limit)
    .offset(offset);

  const rowsQueryWithSector = db
    .select(baseSelect)
    .from(records)
    .innerJoin(organisations, eq(records.organisationId, organisations.id))
    .innerJoin(sources, eq(records.sourceId, sources.id))
    .leftJoin(interestDetails, eq(interestDetails.recordId, records.id))
    .leftJoin(travelDetails, eq(travelDetails.recordId, records.id))
    .where(where ?? sql`1=1`)
    .orderBy(sql`${records.date} DESC NULLS LAST`)
    .limit(limit)
    .offset(offset);

  // Public funding the Electoral Commission lists in its donations register (for example Short
  // money and policy development grants) is added up apart from donations from people and bodies.
  const KIND_FOR_TOTALS = sql`case when ${records.recordType} = 'donation' and ${records.title} like 'Public Funds from %' then 'public_funds' else ${records.recordType}::text end`;
  const totalsQuery = (opts.sector
    ? db.select({ recordType: sql<string>`${KIND_FOR_TOTALS}`, total: sql<string>`coalesce(sum(${records.amount}), 0)`, withAmount: sql<number>`count(${records.amount})::int`, n: count() }).from(records).innerJoin(organisations, eq(records.organisationId, organisations.id))
    : db.select({ recordType: sql<string>`${KIND_FOR_TOTALS}`, total: sql<string>`coalesce(sum(${records.amount}), 0)`, withAmount: sql<number>`count(${records.amount})::int`, n: count() }).from(records)
  ).where(where ?? sql`1=1`).groupBy(sql`1`);
  const [totalResult, rows, totalsRows] = await Promise.all([
    opts.sector
      ? db.select({ count: count() }).from(records).innerJoin(organisations, eq(records.organisationId, organisations.id)).where(where ?? sql`1=1`)
      : db.select({ count: count() }).from(records).where(where ?? sql`1=1`),
    opts.sector ? rowsQueryWithSector : rowsQueryNoSector,
    totalsQuery,
  ]);

  const formattedRecords: RecordSummary[] = [];
  for (const r of rows) {
    const fromDesc = r.recordType === "interest" && (r as { interestDescription?: string | null }).interestDescription
      ? extractAmountFromText((r as { interestDescription?: string | null }).interestDescription)
      : null;
    const fromSummary = r.recordType === "interest" && r.summary ? extractAmountFromText(r.summary) : null;
    const fromTravelCost = r.recordType === "travel" && (r as { travelCost?: string | null }).travelCost
      ? (r as { travelCost?: string | null }).travelCost
      : null;
    const effectiveAmount = (r.amount ?? fromDesc ?? fromSummary ?? fromTravelCost) ?? null;
    let entityName: string | null = null;
    let entitySlug: string | null = null;
    let entityType: string | null = null;

    if (r.personId) {
      const p = await db.select({ name: people.name, slug: people.slug }).from(people).where(eq(people.id, r.personId)).limit(1);
      if (p[0]) { entityName = p[0].name; entitySlug = p[0].slug; entityType = "person"; }
    } else if (r.recipientOrganisationId) {
      const o = await db.select({ name: organisations.name, slug: organisations.slug }).from(organisations).where(eq(organisations.id, r.recipientOrganisationId)).limit(1);
      if (o[0]) { entityName = o[0].name; entitySlug = o[0].slug; entityType = "organisation"; }
    } else if (r.organisationId) {
      const o = await db.select({ name: organisations.name, slug: organisations.slug }).from(organisations).where(eq(organisations.id, r.organisationId)).limit(1);
      if (o[0]) { entityName = o[0].name; entitySlug = o[0].slug; entityType = "organisation"; }
    } else if (r.appgId) {
      const a = await db.select({ name: appgs.name, slug: appgs.slug }).from(appgs).where(eq(appgs.id, r.appgId)).limit(1);
      if (a[0]) { entityName = a[0].name; entitySlug = a[0].slug; entityType = "appg"; }
    }

    formattedRecords.push({
      id: r.id,
      title: r.title,
      recordType: r.recordType,
      date: r.date ? r.date.toISOString() : null,
      reviewStatus: r.reviewStatus,
      directness: r.directness,
      amount: effectiveAmount,
      entityName,
      entitySlug,
      entityType,
      linksPerson: r.personId != null,
      linksOrganisation: r.organisationId != null || r.recipientOrganisationId != null,
      linksAppg: r.appgId != null,
      sourceName: r.sourceName,
      sourceId: r.sourceId,
    });
  }

  return {
    records: formattedRecords,
    total: totalResult[0].count,
    page,
    limit,
    amountTotals: totalsRows
      .map((t) => ({ recordType: String(t.recordType), total: Number(t.total), withAmount: Number(t.withAmount), records: Number(t.n) }))
      .filter((t) => t.withAmount > 0)
      .sort((a, b) => a.recordType.localeCompare(b.recordType)),
  };
}

/** Admin-only: search by title, summary, EC ref, or numeric id (includes approved records). */
export async function searchAdminRecords(opts: {
  q: string;
  page?: number;
  limit?: number;
}): Promise<RecordsIndexResult> {
  const raw = opts.q.trim();
  if (!raw) {
    return { records: [], total: 0, page: 1, limit: opts.limit ?? 20 };
  }
  const page = opts.page ?? 1;
  const limit = Math.min(100, Math.max(1, opts.limit ?? 20));
  const offset = (page - 1) * limit;
  const pattern = `%${raw}%`;
  const idNum = parseInt(raw, 10);
  const idMatch = Number.isFinite(idNum) && idNum > 0 && String(idNum) === raw;

  const searchCond = idMatch
    ? or(ilike(records.title, pattern), ilike(records.summary, pattern), ilike(records.ecRef, pattern), eq(records.id, idNum))
    : or(ilike(records.title, pattern), ilike(records.summary, pattern), ilike(records.ecRef, pattern));

  const where = searchCond!;

  const [totalResult, rows] = await Promise.all([
    db.select({ count: count() }).from(records).where(where),
    db
      .select({
        id: records.id,
        title: records.title,
        summary: records.summary,
        recordType: records.recordType,
        date: records.date,
        reviewStatus: records.reviewStatus,
        directness: records.directness,
        amount: records.amount,
        sourceId: sources.id,
        sourceName: sources.name,
        personId: records.personId,
        organisationId: records.organisationId,
        recipientOrganisationId: records.recipientOrganisationId,
        appgId: records.appgId,
        interestDescription: interestDetails.description,
        travelCost: travelDetails.cost,
      })
      .from(records)
      .innerJoin(sources, eq(records.sourceId, sources.id))
      .leftJoin(interestDetails, eq(interestDetails.recordId, records.id))
      .leftJoin(travelDetails, eq(travelDetails.recordId, records.id))
      .where(where)
      .orderBy(desc(records.updatedAt))
      .limit(limit)
      .offset(offset),
  ]);

  const formattedRecords: RecordSummary[] = [];
  for (const r of rows) {
    const fromDesc =
      r.recordType === "interest" && (r as { interestDescription?: string | null }).interestDescription
        ? extractAmountFromText((r as { interestDescription?: string | null }).interestDescription)
        : null;
    const fromSummary = r.recordType === "interest" && r.summary ? extractAmountFromText(r.summary) : null;
    const fromTravelCost =
      r.recordType === "travel" && (r as { travelCost?: string | null }).travelCost
        ? (r as { travelCost?: string | null }).travelCost
        : null;
    const effectiveAmount = (r.amount ?? fromDesc ?? fromSummary ?? fromTravelCost) ?? null;
    let entityName: string | null = null;
    let entitySlug: string | null = null;
    let entityType: string | null = null;

    if (r.personId) {
      const p = await db.select({ name: people.name, slug: people.slug }).from(people).where(eq(people.id, r.personId)).limit(1);
      if (p[0]) {
        entityName = p[0].name;
        entitySlug = p[0].slug;
        entityType = "person";
      }
    } else if (r.recipientOrganisationId) {
      const o = await db.select({ name: organisations.name, slug: organisations.slug }).from(organisations).where(eq(organisations.id, r.recipientOrganisationId)).limit(1);
      if (o[0]) { entityName = o[0].name; entitySlug = o[0].slug; entityType = "organisation"; }
    } else if (r.organisationId) {
      const o = await db
        .select({ name: organisations.name, slug: organisations.slug })
        .from(organisations)
        .where(eq(organisations.id, r.organisationId))
        .limit(1);
      if (o[0]) {
        entityName = o[0].name;
        entitySlug = o[0].slug;
        entityType = "organisation";
      }
    } else if (r.appgId) {
      const a = await db.select({ name: appgs.name, slug: appgs.slug }).from(appgs).where(eq(appgs.id, r.appgId)).limit(1);
      if (a[0]) {
        entityName = a[0].name;
        entitySlug = a[0].slug;
        entityType = "appg";
      }
    }

    formattedRecords.push({
      id: r.id,
      title: r.title,
      recordType: r.recordType,
      date: r.date ? r.date.toISOString() : null,
      reviewStatus: r.reviewStatus,
      directness: r.directness,
      amount: effectiveAmount,
      entityName,
      entitySlug,
      entityType,
      linksPerson: r.personId != null,
      linksOrganisation: r.organisationId != null || r.recipientOrganisationId != null,
      linksAppg: r.appgId != null,
      sourceName: r.sourceName,
      sourceId: r.sourceId,
    });
  }

  return {
    records: formattedRecords,
    total: totalResult[0].count,
    page,
    limit,
  };
}

export type RecordDetail = {
  id: number;
  title: string;
  summary: string | null;
  recordType: string;
  date: string | null;
  amount: string | null;
  disclosureNote: string | null;
  sourceRecordUrl: string | null;
  sourceRecordUrlNote: string | null;
  reviewStatus: string;
  directness: string;
  confidenceBand: string;
  source: {
    id: number;
    name: string;
    sourceType: string;
    url: string | null;
    retrievedAt: string | null;
  };
  linkedEntities: Array<{
    id: number;
    name: string;
    slug: string;
    entityType: string;
  }>;
  donationDetail: {
    donorName: string;
    donorType: string | null;
    amount: string;
    receivedDate: string | null;
    acceptedDate: string | null;
  } | null;
  interestDetail: {
    interestType: string;
    description: string | null;
    registeredDate: string | null;
  } | null;
  travelDetail: {
    destination: string;
    purpose: string | null;
    cost: string | null;
    sponsor: string | null;
    travelDates: string | null;
  } | null;
  appgOfficerDetail: {
    role: string;
    appointedDate: string | null;
  } | null;
  appgSupportDetail: {
    supportType: string;
    value: string | null;
    provider: string | null;
  } | null;
  /** Electoral Commission / register reference when present (distinct donations can share title/amount). */
  ecRef: string | null;
};

async function buildRecordDetail(
  r: typeof records.$inferSelect,
  s: typeof sources.$inferSelect,
): Promise<RecordDetail> {
  const linkedEntities: RecordDetail["linkedEntities"] = [];
  if (r.personId) {
    const p = await db.select().from(people).where(eq(people.id, r.personId)).limit(1);
    if (p[0]) linkedEntities.push({ id: p[0].id, name: p[0].name, slug: p[0].slug, entityType: "person" });
  }
  if (r.organisationId) {
    const o = await db.select().from(organisations).where(eq(organisations.id, r.organisationId)).limit(1);
    if (o[0]) linkedEntities.push({ id: o[0].id, name: o[0].name, slug: o[0].slug, entityType: "organisation" });
  }
  if (r.recipientOrganisationId && r.recipientOrganisationId !== r.organisationId) {
    const o = await db.select().from(organisations).where(eq(organisations.id, r.recipientOrganisationId)).limit(1);
    if (o[0]) linkedEntities.push({ id: o[0].id, name: o[0].name, slug: o[0].slug, entityType: "organisation" });
  }
  if (r.appgId) {
    const a = await db.select().from(appgs).where(eq(appgs.id, r.appgId)).limit(1);
    if (a[0]) linkedEntities.push({ id: a[0].id, name: a[0].name, slug: a[0].slug, entityType: "appg" });
  }

  let donationDetail: RecordDetail["donationDetail"] = null;
  if (r.recordType === "donation") {
    const dd = await db.select().from(donationDetails).where(eq(donationDetails.recordId, r.id)).limit(1);
    if (dd[0]) {
      donationDetail = {
        donorName: dd[0].donorName,
        donorType: dd[0].donorType,
        amount: dd[0].amount,
        receivedDate: dd[0].receivedDate ? dd[0].receivedDate.toISOString() : null,
        acceptedDate: dd[0].acceptedDate ? dd[0].acceptedDate.toISOString() : null,
      };
    }
  }

  let interestDetail: RecordDetail["interestDetail"] = null;
  if (r.recordType === "interest") {
    const id_ = await db.select().from(interestDetails).where(eq(interestDetails.recordId, r.id)).limit(1);
    if (id_[0]) {
      interestDetail = {
        interestType: id_[0].interestType,
        description: id_[0].description,
        registeredDate: id_[0].registeredDate ? id_[0].registeredDate.toISOString() : null,
      };
    }
  }

  let travelDetail: RecordDetail["travelDetail"] = null;
  if (r.recordType === "travel") {
    const td = await db.select().from(travelDetails).where(eq(travelDetails.recordId, r.id)).limit(1);
    if (td[0]) {
      travelDetail = {
        destination: td[0].destination,
        purpose: td[0].purpose,
        cost: td[0].cost,
        sponsor: td[0].sponsor,
        travelDates: td[0].travelDates,
      };
    }
  }

  let appgOfficerDetail: RecordDetail["appgOfficerDetail"] = null;
  if (r.recordType === "appg_officer") {
    const od = await db
      .select()
      .from(appgOfficerDetails)
      .where(eq(appgOfficerDetails.recordId, r.id))
      .limit(1);
    if (od[0]) {
      appgOfficerDetail = {
        role: od[0].role,
        appointedDate: od[0].appointedDate ? od[0].appointedDate.toISOString() : null,
      };
    }
  }

  let appgSupportDetail: RecordDetail["appgSupportDetail"] = null;
  if (r.recordType === "appg_support") {
    const sd = await db
      .select()
      .from(appgSupportDetails)
      .where(eq(appgSupportDetails.recordId, r.id))
      .limit(1);
    if (sd[0]) {
      appgSupportDetail = {
        supportType: sd[0].supportType,
        value: sd[0].value != null ? String(sd[0].value) : null,
        provider: sd[0].provider,
      };
    }
  }

  return {
    id: r.id,
    title: r.title,
    summary: r.summary,
    recordType: r.recordType,
    date: r.date ? r.date.toISOString() : null,
    amount: r.amount,
    disclosureNote: r.disclosureNote,
    ...(await sourceRecordLink(r)),
    reviewStatus: r.reviewStatus,
    directness: r.directness,
    confidenceBand: r.confidenceBand,
    ecRef: r.ecRef ?? null,
    source: {
      id: s.id,
      name: s.name,
      sourceType: s.sourceType,
      url: s.url,
      retrievedAt: s.retrievedAt ? s.retrievedAt.toISOString() : null,
    },
    linkedEntities,
    donationDetail,
    interestDetail,
    travelDetail,
    appgOfficerDetail,
    appgSupportDetail,
  };
}

export async function getRecordPageData(id: number): Promise<RecordDetail | null> {
  const rows = await db
    .select()
    .from(records)
    .innerJoin(sources, eq(records.sourceId, sources.id))
    .where(and(eq(records.id, id), inArray(records.reviewStatus, APPROVED_STATUSES)))
    .limit(1);

  if (rows.length === 0) return null;
  const row = rows[0];
  return buildRecordDetail(row.records, row.sources);
}

export type RecordLineage = {
  recordId: number;
  sourceId: number;
  sourceName: string;
  rawSourceRowId: number | null;
  rawCreatedAt: string | null;
  recordDate: string | null;
};

export async function getRecordLineageData(id: number): Promise<RecordLineage | null> {
  const rows = await db
    .select({
      recordId: records.id,
      recordDate: records.date,
      rawSourceRowId: records.rawSourceRowId,
      sourceId: sources.id,
      sourceName: sources.name,
      rawCreatedAt: sourceRecordsRaw.createdAt,
    })
    .from(records)
    .innerJoin(sources, eq(records.sourceId, sources.id))
    .leftJoin(sourceRecordsRaw, eq(records.rawSourceRowId, sourceRecordsRaw.id))
    .where(eq(records.id, id))
    .limit(1);

  if (rows.length === 0) return null;
  const r = rows[0];
  return {
    recordId: r.recordId,
    sourceId: r.sourceId,
    sourceName: r.sourceName,
    rawSourceRowId: r.rawSourceRowId ?? null,
    rawCreatedAt: r.rawCreatedAt ? r.rawCreatedAt.toISOString() : null,
    recordDate: r.recordDate ? r.recordDate.toISOString() : null,
  };
}

export type RecordRawSnippet = {
  recordId: number;
  rawSourceRowId: number | null;
  rawCreatedAt: string | null;
  rawSnippet: string | null;
  truncated: boolean;
};

export async function getRecordRawSnippetData(id: number, opts?: { maxChars?: number }): Promise<RecordRawSnippet | null> {
  const maxChars = opts?.maxChars ?? 1500;
  const rows = await db
    .select({
      recordId: records.id,
      rawSourceRowId: records.rawSourceRowId,
      rawCreatedAt: sourceRecordsRaw.createdAt,
      rawData: sourceRecordsRaw.rawData,
    })
    .from(records)
    .leftJoin(sourceRecordsRaw, eq(records.rawSourceRowId, sourceRecordsRaw.id))
    .where(eq(records.id, id))
    .limit(1);

  if (rows.length === 0) return null;
  const r = rows[0];
  if (!r.rawData) {
    return {
      recordId: r.recordId,
      rawSourceRowId: r.rawSourceRowId ?? null,
      rawCreatedAt: r.rawCreatedAt ? r.rawCreatedAt.toISOString() : null,
      rawSnippet: null,
      truncated: false,
    };
  }

  const rawText = String(r.rawData);
  const truncated = rawText.length > maxChars;
  const rawSnippet = truncated ? `${rawText.slice(0, maxChars)}\n... (truncated)` : rawText;

  return {
    recordId: r.recordId,
    rawSourceRowId: r.rawSourceRowId ?? null,
    rawCreatedAt: r.rawCreatedAt ? r.rawCreatedAt.toISOString() : null,
    rawSnippet,
    truncated,
  };
}

export type RecordRawFull = {
  recordId: number;
  rawSourceRowId: number | null;
  rawData: string | null;
};

/** Returns full raw source data (no truncation) for provenance display. */
export async function getRecordRawFullData(id: number): Promise<RecordRawFull | null> {
  const rows = await db
    .select({
      recordId: records.id,
      rawSourceRowId: records.rawSourceRowId,
      rawData: sourceRecordsRaw.rawData,
    })
    .from(records)
    .leftJoin(sourceRecordsRaw, eq(records.rawSourceRowId, sourceRecordsRaw.id))
    .where(eq(records.id, id))
    .limit(1);

  if (rows.length === 0) return null;
  const r = rows[0];
  return {
    recordId: r.recordId,
    rawSourceRowId: r.rawSourceRowId ?? null,
    rawData: r.rawData ? String(r.rawData) : null,
  };
}

const REVIEW_QUEUE_STATUSES: ReviewStatus[] = ["unreviewed", "auto_ingested"];

/**
 * Statuses that make a record visible on the public site.
 * "auto_ingested" = copied from an official register (Parliament, Electoral Commission,
 * Companies House) and shown with the label "From official register — not individually reviewed".
 * "unreviewed" (e.g. manual entries) and "disputed" stay hidden.
 */
export const APPROVED_STATUSES: ReviewStatus[] = ["auto_ingested", "human_checked", "corrected"];
export const PUBLIC_STATUSES = APPROVED_STATUSES;

/** Statuses meaning a person has actually looked at the record. */
export const HUMAN_REVIEWED_STATUSES: ReviewStatus[] = ["human_checked", "corrected"];

export type ReviewQueueRecord = {
  id: number;
  title: string;
  recordType: string;
  date: string | null;
  amount: string | null;
  reviewStatus: string;
  reviewNote: string | null;
  evidenceBand?: "High" | "Medium" | "Low";
  sourceId: number;
  sourceName: string;
  entityName: string | null;
  entitySlug: string | null;
  entityType: string | null;
  updatedAt: string;
};

export type ReviewQueueResult = {
  records: ReviewQueueRecord[];
  total: number;
  page: number;
  limit: number;
};

export async function getReviewQueueRecords(opts: {
  page?: number;
  limit?: number;
}): Promise<ReviewQueueResult> {
  const page = opts.page ?? 1;
  const limit = opts.limit ?? 20;
  const offset = (page - 1) * limit;
  const where = inArray(records.reviewStatus, REVIEW_QUEUE_STATUSES);

  const [totalResult, rows] = await Promise.all([
    db.select({ count: count() }).from(records).where(where),
    db
      .select({
        id: records.id,
        title: records.title,
        recordType: records.recordType,
        date: records.date,
        amount: records.amount,
        reviewStatus: records.reviewStatus,
        reviewNote: records.reviewNote,
        directness: records.directness,
        confidenceBand: records.confidenceBand,
        sourceId: sources.id,
        sourceName: sources.name,
        personId: records.personId,
        organisationId: records.organisationId,
        recipientOrganisationId: records.recipientOrganisationId,
        appgId: records.appgId,
        updatedAt: records.updatedAt,
      })
      .from(records)
      .innerJoin(sources, eq(records.sourceId, sources.id))
      .where(where)
      .orderBy(desc(records.updatedAt))
      .limit(limit)
      .offset(offset),
  ]);

  const formatted: ReviewQueueRecord[] = [];
  for (const r of rows) {
    let entityName: string | null = null;
    let entitySlug: string | null = null;
    let entityType: string | null = null;
    if (r.personId) {
      const p = await db.select({ name: people.name, slug: people.slug }).from(people).where(eq(people.id, r.personId)).limit(1);
      if (p[0]) { entityName = p[0].name; entitySlug = p[0].slug; entityType = "person"; }
    } else if (r.recipientOrganisationId) {
      const o = await db.select({ name: organisations.name, slug: organisations.slug }).from(organisations).where(eq(organisations.id, r.recipientOrganisationId)).limit(1);
      if (o[0]) { entityName = o[0].name; entitySlug = o[0].slug; entityType = "organisation"; }
    } else if (r.organisationId) {
      const o = await db.select({ name: organisations.name, slug: organisations.slug }).from(organisations).where(eq(organisations.id, r.organisationId)).limit(1);
      if (o[0]) { entityName = o[0].name; entitySlug = o[0].slug; entityType = "organisation"; }
    } else if (r.appgId) {
      const a = await db.select({ name: appgs.name, slug: appgs.slug }).from(appgs).where(eq(appgs.id, r.appgId)).limit(1);
      if (a[0]) { entityName = a[0].name; entitySlug = a[0].slug; entityType = "appg"; }
    }

    const directness = String((r as any).directness ?? "direct");
    const confidenceBand = String((r as any).confidenceBand ?? "medium");
    const evidenceBand: "High" | "Medium" | "Low" =
      directness !== "direct"
        ? "Low"
        : confidenceBand === "high"
          ? "High"
          : confidenceBand === "medium"
            ? "Medium"
            : "Low";

    formatted.push({
      id: r.id,
      title: r.title,
      recordType: r.recordType,
      date: r.date ? r.date.toISOString() : null,
      amount: r.amount,
      reviewStatus: r.reviewStatus,
      reviewNote: r.reviewNote,
      evidenceBand,
      sourceId: r.sourceId,
      sourceName: r.sourceName,
      entityName,
      entitySlug,
      entityType,
      updatedAt: r.updatedAt.toISOString(),
    });
  }
  return { records: formatted, total: totalResult[0].count, page, limit };
}

export async function updateRecordReviewStatus(
  recordId: number,
  data: { status: ReviewStatus; note?: string | null }
): Promise<boolean> {
  const allowed: ReviewStatus[] = ["human_checked", "disputed", "corrected"];
  if (!allowed.includes(data.status)) {
    return false;
  }
  const updated = await db
    .update(records)
    .set({
      reviewStatus: data.status,
      updatedAt: new Date(),
      ...(data.note !== undefined && { reviewNote: data.note || null }),
    })
    .where(eq(records.id, recordId))
    .returning({ id: records.id });
  return updated.length > 0;
}

export type BulkApproveOptions = {
  sourceId?: number;
  sourceType?: string;
  recordType?: string;
  limit?: number;
};

export type BulkApproveResult = {
  updated: number;
};

const BULK_APPROVE_BATCH = 50_000;

/** Bulk approve records (set review_status = human_checked). Filters: sourceId, sourceType, recordType. Optional limit. */
export type AdminRecordFull = RecordDetail & {
  reviewNote: string | null;
  adminFlagged: boolean;
  personId: number | null;
  organisationId: number | null;
  appgId: number | null;
  councilId: number | null;
  planningApplicationId: number | null;
  committeeId: number | null;
  rawSourceRowId: number | null;
  updatedAt: string;
};

export async function getAdminRecordFull(id: number): Promise<AdminRecordFull | null> {
  const rows = await db
    .select()
    .from(records)
    .innerJoin(sources, eq(records.sourceId, sources.id))
    .where(eq(records.id, id))
    .limit(1);

  if (rows.length === 0) return null;
  const r = rows[0].records;
  const s = rows[0].sources;
  const base = await buildRecordDetail(r, s);
  return {
    ...base,
    reviewNote: r.reviewNote,
    adminFlagged: r.adminFlagged,
    personId: r.personId,
    organisationId: r.organisationId,
    appgId: r.appgId,
    councilId: r.councilId,
    planningApplicationId: r.planningApplicationId,
    committeeId: r.committeeId,
    rawSourceRowId: r.rawSourceRowId ?? null,
    updatedAt: r.updatedAt.toISOString(),
  };
}

export type AdminRecordUpdateInput = Partial<{
  title: string;
  summary: string | null;
  recordType: RecordType;
  date: string | null;
  amount: string | null;
  reviewStatus: ReviewStatus;
  reviewNote: string | null;
  disclosureNote: string | null;
  directness: Directness;
  confidenceBand: "low" | "medium" | "high";
  ecRef: string | null;
  adminFlagged: boolean;
  personId: number | null;
  organisationId: number | null;
  appgId: number | null;
  councilId: number | null;
  planningApplicationId: number | null;
  committeeId: number | null;
  donationDetail: {
    donorName: string;
    donorType: string | null;
    amount: string;
    receivedDate: string | null;
    acceptedDate: string | null;
  };
  interestDetail: {
    interestType: string;
    description: string | null;
    registeredDate: string | null;
  };
  travelDetail: {
    destination: string;
    purpose: string | null;
    cost: string | null;
    sponsor: string | null;
    travelDates: string | null;
  };
  appgOfficerDetail: { role: string; appointedDate: string | null };
  appgSupportDetail: { supportType: string; value: string | null; provider: string | null };
}>;

async function ensureDefaultDetailRowsForRecordType(recordId: number, recordType: RecordType): Promise<void> {
  switch (recordType) {
    case "donation": {
      const existing = await db.select({ id: donationDetails.id }).from(donationDetails).where(eq(donationDetails.recordId, recordId)).limit(1);
      if (existing.length === 0) {
        await db.insert(donationDetails).values({
          recordId,
          donorName: "",
          donorType: null,
          amount: "0",
        });
      }
      break;
    }
    case "interest": {
      const existing = await db.select({ id: interestDetails.id }).from(interestDetails).where(eq(interestDetails.recordId, recordId)).limit(1);
      if (existing.length === 0) {
        await db.insert(interestDetails).values({
          recordId,
          interestType: "",
          description: null,
        });
      }
      break;
    }
    case "travel": {
      const existing = await db.select({ id: travelDetails.id }).from(travelDetails).where(eq(travelDetails.recordId, recordId)).limit(1);
      if (existing.length === 0) {
        await db.insert(travelDetails).values({
          recordId,
          destination: "",
          purpose: null,
          cost: null,
          sponsor: null,
          travelDates: null,
        });
      }
      break;
    }
    case "appg_officer": {
      const existing = await db.select({ id: appgOfficerDetails.id }).from(appgOfficerDetails).where(eq(appgOfficerDetails.recordId, recordId)).limit(1);
      if (existing.length === 0) {
        await db.insert(appgOfficerDetails).values({
          recordId,
          role: "",
          appointedDate: null,
        });
      }
      break;
    }
    case "appg_support": {
      const existing = await db.select({ id: appgSupportDetails.id }).from(appgSupportDetails).where(eq(appgSupportDetails.recordId, recordId)).limit(1);
      if (existing.length === 0) {
        await db.insert(appgSupportDetails).values({
          recordId,
          supportType: "",
          value: null,
          provider: null,
        });
      }
      break;
    }
    default:
      break;
  }
}

export async function adminUpdateRecord(recordId: number, patch: AdminRecordUpdateInput): Promise<boolean> {
  const [current] = await db
    .select({ id: records.id, recordType: records.recordType })
    .from(records)
    .where(eq(records.id, recordId))
    .limit(1);
  if (!current) return false;

  if (patch.recordType !== undefined && patch.recordType !== current.recordType) {
    await ensureDefaultDetailRowsForRecordType(recordId, patch.recordType);
  }

  const recordPatch: Partial<typeof records.$inferInsert> = { updatedAt: new Date() };
  if (patch.title !== undefined) recordPatch.title = patch.title;
  if (patch.summary !== undefined) recordPatch.summary = patch.summary;
  if (patch.recordType !== undefined) recordPatch.recordType = patch.recordType;
  if (patch.date !== undefined) recordPatch.date = patch.date ? new Date(patch.date) : null;
  if (patch.amount !== undefined) recordPatch.amount = patch.amount;
  if (patch.reviewStatus !== undefined) recordPatch.reviewStatus = patch.reviewStatus;
  if (patch.reviewNote !== undefined) recordPatch.reviewNote = patch.reviewNote;
  if (patch.disclosureNote !== undefined) recordPatch.disclosureNote = patch.disclosureNote;
  if (patch.directness !== undefined) recordPatch.directness = patch.directness;
  if (patch.confidenceBand !== undefined) recordPatch.confidenceBand = patch.confidenceBand;
  if (patch.ecRef !== undefined) recordPatch.ecRef = patch.ecRef;
  if (patch.adminFlagged !== undefined) recordPatch.adminFlagged = patch.adminFlagged;
  if (patch.personId !== undefined) recordPatch.personId = patch.personId;
  if (patch.organisationId !== undefined) recordPatch.organisationId = patch.organisationId;
  if (patch.appgId !== undefined) recordPatch.appgId = patch.appgId;
  if (patch.councilId !== undefined) recordPatch.councilId = patch.councilId;
  if (patch.planningApplicationId !== undefined) recordPatch.planningApplicationId = patch.planningApplicationId;
  if (patch.committeeId !== undefined) recordPatch.committeeId = patch.committeeId;

  await db.update(records).set(recordPatch).where(eq(records.id, recordId));

  if (patch.donationDetail) {
    await db
      .update(donationDetails)
      .set({
        donorName: patch.donationDetail.donorName,
        donorType: patch.donationDetail.donorType,
        amount: patch.donationDetail.amount,
        receivedDate: patch.donationDetail.receivedDate ? new Date(patch.donationDetail.receivedDate) : null,
        acceptedDate: patch.donationDetail.acceptedDate ? new Date(patch.donationDetail.acceptedDate) : null,
      })
      .where(eq(donationDetails.recordId, recordId));
  }
  if (patch.interestDetail) {
    await db
      .update(interestDetails)
      .set({
        interestType: patch.interestDetail.interestType,
        description: patch.interestDetail.description,
        registeredDate: patch.interestDetail.registeredDate ? new Date(patch.interestDetail.registeredDate) : null,
      })
      .where(eq(interestDetails.recordId, recordId));
  }
  if (patch.travelDetail) {
    await db
      .update(travelDetails)
      .set({
        destination: patch.travelDetail.destination,
        purpose: patch.travelDetail.purpose,
        cost: patch.travelDetail.cost,
        sponsor: patch.travelDetail.sponsor,
        travelDates: patch.travelDetail.travelDates,
      })
      .where(eq(travelDetails.recordId, recordId));
  }
  if (patch.appgOfficerDetail) {
    await db
      .update(appgOfficerDetails)
      .set({
        role: patch.appgOfficerDetail.role,
        appointedDate: patch.appgOfficerDetail.appointedDate ? new Date(patch.appgOfficerDetail.appointedDate) : null,
      })
      .where(eq(appgOfficerDetails.recordId, recordId));
  }
  if (patch.appgSupportDetail) {
    await db
      .update(appgSupportDetails)
      .set({
        supportType: patch.appgSupportDetail.supportType,
        value: patch.appgSupportDetail.value,
        provider: patch.appgSupportDetail.provider,
      })
      .where(eq(appgSupportDetails.recordId, recordId));
  }

  return true;
}

export type AdminRecordCreateInput = {
  sourceId: number;
  title: string;
  recordType: RecordType;
  summary?: string | null;
  date?: string | null;
  amount?: string | null;
  reviewStatus?: ReviewStatus;
  reviewNote?: string | null;
  ecRef?: string | null;
  adminFlagged?: boolean;
  personId?: number | null;
  organisationId?: number | null;
  appgId?: number | null;
  donationDetail?: AdminRecordUpdateInput["donationDetail"];
  interestDetail?: AdminRecordUpdateInput["interestDetail"];
  travelDetail?: AdminRecordUpdateInput["travelDetail"];
  appgOfficerDetail?: AdminRecordUpdateInput["appgOfficerDetail"];
  appgSupportDetail?: AdminRecordUpdateInput["appgSupportDetail"];
};

export async function adminCreateRecord(input: AdminRecordCreateInput): Promise<{ id: number } | null> {
  const src = await db.select({ id: sources.id }).from(sources).where(eq(sources.id, input.sourceId)).limit(1);
  if (src.length === 0) return null;

  const [inserted] = await db
    .insert(records)
    .values({
      title: input.title,
      summary: input.summary ?? null,
      recordType: input.recordType,
      date: input.date ? new Date(input.date) : null,
      amount: input.amount ?? null,
      reviewStatus: input.reviewStatus ?? "human_checked",
      reviewNote: input.reviewNote ?? null,
      directness: "direct",
      confidenceBand: "medium",
      sourceId: input.sourceId,
      ecRef: input.ecRef ?? null,
      adminFlagged: input.adminFlagged ?? false,
      personId: input.personId ?? null,
      organisationId: input.organisationId ?? null,
      appgId: input.appgId ?? null,
    })
    .returning({ id: records.id });

  const id = inserted.id;

  if (input.donationDetail) {
    await db.insert(donationDetails).values({
      recordId: id,
      donorName: input.donationDetail.donorName,
      donorType: input.donationDetail.donorType,
      amount: input.donationDetail.amount,
      receivedDate: input.donationDetail.receivedDate ? new Date(input.donationDetail.receivedDate) : null,
      acceptedDate: input.donationDetail.acceptedDate ? new Date(input.donationDetail.acceptedDate) : null,
    });
  }
  if (input.interestDetail) {
    await db.insert(interestDetails).values({
      recordId: id,
      interestType: input.interestDetail.interestType,
      description: input.interestDetail.description,
      registeredDate: input.interestDetail.registeredDate ? new Date(input.interestDetail.registeredDate) : null,
    });
  }
  if (input.travelDetail) {
    await db.insert(travelDetails).values({
      recordId: id,
      destination: input.travelDetail.destination,
      purpose: input.travelDetail.purpose,
      cost: input.travelDetail.cost,
      sponsor: input.travelDetail.sponsor,
      travelDates: input.travelDetail.travelDates,
    });
  }
  if (input.appgOfficerDetail) {
    await db.insert(appgOfficerDetails).values({
      recordId: id,
      role: input.appgOfficerDetail.role,
      appointedDate: input.appgOfficerDetail.appointedDate ? new Date(input.appgOfficerDetail.appointedDate) : null,
    });
  }
  if (input.appgSupportDetail) {
    await db.insert(appgSupportDetails).values({
      recordId: id,
      supportType: input.appgSupportDetail.supportType,
      value: input.appgSupportDetail.value,
      provider: input.appgSupportDetail.provider,
    });
  }

  return { id };
}

/** Hard-delete a canonical record and dependent rows (admin / verification). Approved records cannot be deleted. */
export async function deleteRecordById(recordId: number): Promise<{ ok: boolean; error?: string }> {
  const [existing] = await db
    .select({ reviewStatus: records.reviewStatus })
    .from(records)
    .where(eq(records.id, recordId))
    .limit(1);
  if (!existing) {
    return { ok: false, error: "Record not found" };
  }
  if (HUMAN_REVIEWED_STATUSES.includes(existing.reviewStatus as ReviewStatus)) {
    return {
      ok: false,
      error: "Approved records cannot be deleted. Edit or dispute them instead to preserve transparency.",
    };
  }

  try {
    await db.transaction(async (tx) => {
      await tx.update(ingestionRunItems).set({ recordId: null }).where(eq(ingestionRunItems.recordId, recordId));
      await tx.delete(donationDetails).where(eq(donationDetails.recordId, recordId));
      await tx.delete(interestDetails).where(eq(interestDetails.recordId, recordId));
      await tx.delete(travelDetails).where(eq(travelDetails.recordId, recordId));
      await tx.delete(appgOfficerDetails).where(eq(appgOfficerDetails.recordId, recordId));
      await tx.delete(appgSupportDetails).where(eq(appgSupportDetails.recordId, recordId));
      await tx.delete(relationships).where(eq(relationships.recordId, recordId));
      await tx.delete(records).where(eq(records.id, recordId));
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Unknown error" };
  }
}

/**
 * Bulk-publish records as official-register data: moves "unreviewed" rows to "auto_ingested"
 * (shown publicly as "From official register — not individually reviewed").
 * It NEVER sets "human_checked" — only a person reviewing a record may do that.
 */
export async function bulkApproveRecords(opts: BulkApproveOptions = {}): Promise<BulkApproveResult> {
  const conditions: Parameters<typeof and> = [eq(records.reviewStatus, "unreviewed")];
  if (opts.sourceId != null) conditions.push(eq(records.sourceId, opts.sourceId));
  if (opts.recordType) conditions.push(eq(records.recordType, opts.recordType as RecordType));
  if (opts.sourceType) {
    const sourceRows = await db.select({ id: sources.id }).from(sources).where(eq(sources.sourceType, opts.sourceType as any));
    const sourceIds = sourceRows.map((r) => r.id);
    if (sourceIds.length === 0) return { updated: 0 };
    conditions.push(inArray(records.sourceId, sourceIds));
  }

  const where = and(...conditions);
  const maxTotal = opts.limit != null && opts.limit > 0 ? opts.limit : undefined;
  let totalUpdated = 0;

  while (true) {
    const batchSize = maxTotal != null ? Math.min(BULK_APPROVE_BATCH, maxTotal - totalUpdated) : BULK_APPROVE_BATCH;
    if (batchSize <= 0) break;

    const rows = await db.select({ id: records.id }).from(records).where(where).limit(batchSize);
    if (rows.length === 0) break;

    const ids = rows.map((r) => r.id);
    const result = await db
      .update(records)
      .set({ reviewStatus: "auto_ingested", updatedAt: new Date() })
      .where(inArray(records.id, ids))
      .returning({ id: records.id });
    totalUpdated += result.length;
    if (result.length < batchSize) break;
  }

  return { updated: totalUpdated };
}


/** Parties that donations in the records went to, A to Z (for the party filter). */
/** Postgres pattern for an Electoral Commission "[De-registered dd/mm/yy]" ending. */
const DEREGISTERED_RE = String.raw`\s*\[de-?registered[^\]]*\]\s*$`;

export async function getDonationParties(): Promise<{ slug: string; name: string; earlierRegistrations?: string[] }[]> {
  const r = await db.execute(sql`
    select distinct o.slug, o.name from records r join organisations o on o.id = r.recipient_organisation_id
    where r.record_type = 'donation' and o.org_type ilike '%political party%' and ${notFolded("o")}
    order by o.name`);
  const rows = r.rows as { slug: string; name: string }[];
  // The Electoral Commission lists a party that let its registration lapse and registered again as two
  // registrations ("British National Party [De-registered 08/01/16]" and "British National Party").
  // They stay two pages (two official numbers), but the filter offers one choice covering both.
  const gone = (n: string) => /\[de-?registered/i.test(n);
  const key = (n: string) => stripDeregistered(n).toLowerCase();
  const current = new Map(rows.filter((p) => !gone(p.name)).map((p) => [key(p.name), { ...p, earlierRegistrations: [] as string[] }]));
  const out: { slug: string; name: string; earlierRegistrations?: string[] }[] = [];
  for (const p of rows) {
    if (!gone(p.name)) continue;
    const now = current.get(key(p.name));
    if (now) now.earlierRegistrations.push(p.name);
    else out.push(p);
  }
  for (const p of current.values()) out.push(p.earlierRegistrations.length ? p : { slug: p.slug, name: p.name });
  return out.sort((a, b) => a.name.localeCompare(b.name));
}


/**
 * The most exact link we can give to this record at its source: the record itself where the
 * source has a page per record, otherwise the page that lists it (and we say which).
 */
async function sourceRecordLink(r: typeof records.$inferSelect): Promise<{ sourceRecordUrl: string | null; sourceRecordUrlNote: string | null }> {
  let raw: Record<string, unknown> = {};
  if (r.rawSourceRowId) {
    const q = await db.execute(sql`select raw_data from source_records_raw where id = ${r.rawSourceRowId}`);
    let v: unknown = (q.rows[0] as { raw_data?: unknown } | undefined)?.raw_data;
    for (let i = 0; i < 2 && typeof v === "string"; i++) {
      try {
        v = JSON.parse(v);
      } catch {
        break;
      }
    }
    if (v && typeof v === "object") raw = v as Record<string, unknown>;
  }
  // An earlier import put "https://www.gov.uk" in front of addresses that were already full.
  const str = (k: string) =>
    typeof raw[k] === "string" && /^https?:\/\//.test(raw[k] as string) ? (raw[k] as string).replace(/^https?:\/\/[^/]+(?=https?:\/\/)/, "") : null;
  const t = r.externalIdType;
  const exact = (url: string | null) => ({ sourceRecordUrl: url, sourceRecordUrlNote: url ? "Opens this record at the source." : null });
  const listing = (url: string | null, what: string) => ({ sourceRecordUrl: url, sourceRecordUrlNote: url ? what : null });

  if (r.ecRef && (r.recordType === "donation" || t === "electoral_commission_ref"))
    return exact(`https://search.electoralcommission.org.uk/English/Donations/${encodeURIComponent(r.ecRef)}`);
  if (t === "business_appointment_letter") return exact(str("letter") ?? str("publication"));
  if (t === "contracts_finder_award") return exact(str("notice"));
  if (t === "ministers_interest") return listing(str("url"), "Opens the published list this entry appears in.");
  if (t === "ministers_transparency") return listing(str("file"), "Opens the department's published data file (a spreadsheet) that this row comes from.");
  if (t === "scottish_parliament_interest") return listing(str("page"), "Opens the member's register page this entry appears on.");
  if (t === "rmfi_interest_id" || t === "lords_interest_id") {
    const member = raw.member as { id?: number } | undefined;
    const id = member?.id ?? (raw.memberId as number | undefined);
    return listing(id ? `https://members.parliament.uk/member/${id}/registeredinterests` : null, "Opens the member's register of interests on the Parliament website, where this entry is listed.");
  }
  if (t === "ni_assembly_interest" && raw.PersonId)
    return listing(`https://aims.niassembly.gov.uk/mlas/details.aspx?&per=${encodeURIComponent(String(raw.PersonId))}&sel=1&ind=0&prv=0`, "Opens the member's page on the Northern Ireland Assembly website, where the register of interests is listed.");
  return { sourceRecordUrl: null, sourceRecordUrlNote: null };
}
