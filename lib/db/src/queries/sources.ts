import { db } from "../index";
import { sources } from "../schema/sources";
import { records } from "../schema/records";
import { people } from "../schema/people";
import { organisations } from "../schema/organisations";
import { appgs } from "../schema/appgs";
import { interestDetails, travelDetails } from "../schema/record-details";
import { eq, and, inArray, sql, count, asc } from "drizzle-orm";
import { APPROVED_STATUSES } from "./records";
import { extractAmountFromText } from "../extract-amount";

export type LinkedEntity = {
  id: number;
  name: string;
  slug: string;
  entityType: string;
};

export type RecordSummaryForSource = {
  id: number;
  title: string;
  recordType: string;
  date: string | null;
  reviewStatus: string;
  directness: string;
  entityName: string | null;
  entitySlug: string | null;
  entityType: string | null;
  linksPerson: boolean;
  linksOrganisation: boolean;
  linksAppg: boolean;
  amount: string | null;
  sourceName: string | null;
  sourceId: number | null;
};

export type SourcePageData = {
  id: number;
  name: string;
  sourceType: string;
  url: string | null;
  retrievedAt: string | null;
  excerpt: string | null;
  reviewStatus: string;
  linkedRecords: RecordSummaryForSource[];
  linkedRecordsTotal: number;
  linkedEntities: LinkedEntity[];
};

export async function getSourcePageData(id: number): Promise<SourcePageData | null> {
  const sourceRows = await db.select().from(sources).where(eq(sources.id, id)).limit(1);
  if (sourceRows.length === 0) return null;
  const source = sourceRows[0];

  const SOURCE_RECORDS_LIMIT = 100;
  const sourceWhere = and(eq(records.sourceId, source.id), inArray(records.reviewStatus, APPROVED_STATUSES));
  const [totalResult, linkedRecords] = await Promise.all([
    db.select({ count: count() }).from(records).where(sourceWhere),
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
      personId: records.personId,
      organisationId: records.organisationId,
      appgId: records.appgId,
      interestDescription: interestDetails.description,
      travelCost: travelDetails.cost,
    })
    .from(records)
    .leftJoin(interestDetails, eq(interestDetails.recordId, records.id))
    .leftJoin(travelDetails, eq(travelDetails.recordId, records.id))
    .where(sourceWhere)
    .orderBy(sql`${records.date} DESC NULLS LAST`)
    .limit(SOURCE_RECORDS_LIMIT),
  ]);
  const linkedRecordsTotal = totalResult[0]?.count ?? 0;

  const entitySet = new Map<string, LinkedEntity>();
  for (const r of linkedRecords) {
    if (r.personId) {
      const p = await db.select().from(people).where(eq(people.id, r.personId)).limit(1);
      if (p[0]) entitySet.set(`person-${p[0].id}`, { id: p[0].id, name: p[0].name, slug: p[0].slug, entityType: "person" });
    }
    if (r.organisationId) {
      const o = await db.select().from(organisations).where(eq(organisations.id, r.organisationId)).limit(1);
      if (o[0]) entitySet.set(`organisation-${o[0].id}`, { id: o[0].id, name: o[0].name, slug: o[0].slug, entityType: "organisation" });
    }
    if (r.appgId) {
      const a = await db.select().from(appgs).where(eq(appgs.id, r.appgId)).limit(1);
      if (a[0]) entitySet.set(`appg-${a[0].id}`, { id: a[0].id, name: a[0].name, slug: a[0].slug, entityType: "appg" });
    }
  }

  const formattedRecords: RecordSummaryForSource[] = [];
  for (const r of linkedRecords) {
    let entityName: string | null = null;
    let entitySlug: string | null = null;
    let entityType: string | null = null;

    if (r.personId) {
      const e = entitySet.get(`person-${r.personId}`);
      if (e) { entityName = e.name; entitySlug = e.slug; entityType = "person"; }
    } else if (r.organisationId) {
      const e = entitySet.get(`organisation-${r.organisationId}`);
      if (e) { entityName = e.name; entitySlug = e.slug; entityType = "organisation"; }
    } else if (r.appgId) {
      const e = entitySet.get(`appg-${r.appgId}`);
      if (e) { entityName = e.name; entitySlug = e.slug; entityType = "appg"; }
    }

    const fromDesc = r.recordType === "interest" && (r as { interestDescription?: string | null }).interestDescription
      ? extractAmountFromText((r as { interestDescription?: string | null }).interestDescription)
      : null;
    const fromSummary = r.recordType === "interest" && r.summary ? extractAmountFromText(r.summary) : null;
    const fromTravelCost = r.recordType === "travel" && (r as { travelCost?: string | null }).travelCost
      ? (r as { travelCost?: string | null }).travelCost
      : null;
    const effectiveAmount = (r.amount ?? fromDesc ?? fromSummary ?? fromTravelCost) ?? null;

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
      linksOrganisation: r.organisationId != null,
      linksAppg: r.appgId != null,
      sourceName: source.name,
      sourceId: source.id,
    });
  }

  return {
    id: source.id,
    name: source.name,
    sourceType: source.sourceType,
    url: source.url,
    retrievedAt: source.retrievedAt ? source.retrievedAt.toISOString() : null,
    excerpt: source.excerpt,
    reviewStatus: source.reviewStatus,
    linkedRecords: formattedRecords,
    linkedRecordsTotal,
    linkedEntities: Array.from(entitySet.values()),
  };
}

/** For admin dropdowns when creating or linking records. */
export async function listSourcesBrief(): Promise<Array<{ id: number; name: string; sourceType: string }>> {
  return db
    .select({ id: sources.id, name: sources.name, sourceType: sources.sourceType })
    .from(sources)
    .orderBy(asc(sources.name));
}
