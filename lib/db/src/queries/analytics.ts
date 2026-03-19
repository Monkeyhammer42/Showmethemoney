import { db } from "../index";
import { records } from "../schema/records";
import { relationships } from "../schema/relationships";
import { sourceRecordsRaw } from "../schema/sources";
import { eq, and, sql, desc, inArray } from "drizzle-orm";

type EntityType = "person" | "organisation" | "appg";

function computeEvidenceScoreBand(input: {
  directness: string;
  reviewStatus: string;
  confidenceBand: string;
}) {
  const { directness, reviewStatus, confidenceBand } = input;

  const confidenceWeight =
    confidenceBand === "high" ? 60 : confidenceBand === "medium" ? 40 : 20;
  const directnessWeight = directness === "direct" ? 25 : 10;

  let statusWeight = 5;
  const rs = reviewStatus.toLowerCase();
  if (rs === "human_checked" || rs === "corrected") statusWeight = 20;
  else if (rs === "auto_ingested") statusWeight = 15;
  else if (rs === "disputed") statusWeight = 10;
  else statusWeight = 5;

  const evidenceScore = Math.min(100, confidenceWeight + directnessWeight + statusWeight);
  const evidenceBand = evidenceScore >= 75 ? "High" : evidenceScore >= 45 ? "Medium" : "Low";

  return { evidenceScore, evidenceBand };
}

function recordDayKey(date: Date | string | null) {
  if (!date) return null;
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10); // UTC day key
}

export async function getSameDayClusters(opts: {
  entityType: EntityType;
  entityId: number;
  recordTypes?: string[];
  limit?: number;
}) {
  const limit = opts.limit ?? 8;
  const recordTypes = opts.recordTypes && opts.recordTypes.length > 0 ? opts.recordTypes : undefined;

  const whereParts = [getEntityFilter(opts.entityType, opts.entityId)];
  if (recordTypes) whereParts.push(inArray(records.recordType, recordTypes as any));

  const rows = await db
    .select({
      id: records.id,
      date: records.date,
      recordType: records.recordType,
      directness: records.directness,
      confidenceBand: records.confidenceBand,
      reviewStatus: records.reviewStatus,
    })
    .from(records)
    .where(and(...whereParts))
    .orderBy(sql`${records.date} DESC NULLS LAST`)
    .limit(2000);

  const buckets = new Map<string, { dateKey: string; recordIds: number[]; count: number; evidence: { high: number; medium: number; low: number } }>();
  for (const r of rows) {
    const dayKey = recordDayKey(r.date);
    if (!dayKey) continue;

    if (!buckets.has(dayKey)) {
      buckets.set(dayKey, {
        dateKey: dayKey,
        recordIds: [],
        count: 0,
        evidence: { high: 0, medium: 0, low: 0 },
      });
    }

    const bucket = buckets.get(dayKey)!;
    bucket.recordIds.push(r.id);
    bucket.count += 1;

    const { evidenceBand } = computeEvidenceScoreBand({
      directness: r.directness,
      reviewStatus: r.reviewStatus,
      confidenceBand: r.confidenceBand,
    });
    if (evidenceBand === "High") bucket.evidence.high += 1;
    else if (evidenceBand === "Medium") bucket.evidence.medium += 1;
    else bucket.evidence.low += 1;
  }

  const clusters = Array.from(buckets.values())
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      // same count: newest day first
      return b.dateKey.localeCompare(a.dateKey);
    })
    .slice(0, limit);

  return {
    entityType: opts.entityType,
    entityId: opts.entityId,
    recordTypes: recordTypes ?? null,
    clusters,
  };
}

export async function getBurstActivity(opts: {
  entityType: EntityType;
  entityId: number;
  recordTypes?: string[];
  windowDays?: number;
  topLimit?: number;
  bucketGranularity?: "week" | "month";
}) {
  const windowDays = opts.windowDays ?? 30;
  const topLimit = opts.topLimit ?? 3;
  const bucketGranularity = opts.bucketGranularity ?? "month";
  const recordTypes = opts.recordTypes && opts.recordTypes.length > 0 ? opts.recordTypes : undefined;

  const whereParts = [getEntityFilter(opts.entityType, opts.entityId)];
  if (recordTypes) whereParts.push(inArray(records.recordType, recordTypes as any));

  const rows = await db
    .select({
      id: records.id,
      date: records.date,
      directness: records.directness,
      confidenceBand: records.confidenceBand,
      reviewStatus: records.reviewStatus,
    })
    .from(records)
    .where(and(...whereParts))
    .orderBy(sql`${records.date} ASC NULLS LAST`)
    .limit(5000);

  const dated = rows
    .map((r) => {
      const d = r.date ? new Date(r.date) : null;
      if (!d || Number.isNaN(d.getTime())) return null;
      const { evidenceBand } = computeEvidenceScoreBand({
        directness: r.directness,
        reviewStatus: r.reviewStatus,
        confidenceBand: r.confidenceBand,
      });
      return { id: r.id, date: d, evidenceBand };
    })
    .filter(
      (r): r is { id: number; date: Date; evidenceBand: string } =>
        Boolean(r) && Boolean(r.date) && !Number.isNaN(r.date.getTime()),
    );

  if (dated.length === 0) {
    return {
      entityType: opts.entityType,
      entityId: opts.entityId,
      recordTypes: recordTypes ?? null,
      peakWindows: [],
      series: [],
    };
  }

  dated.sort((a, b) => a.date.getTime() - b.date.getTime());

  // Rolling window peaks (inclusive)
  let left = 0;
  const peaks: Array<{
    windowStart: string;
    windowEnd: string;
    count: number;
    recordIds: number[];
    evidence: { high: number; medium: number; low: number };
  }> = [];
  for (let right = 0; right < dated.length; right++) {
    const windowEnd = dated[right].date;
    const windowStart = new Date(windowEnd);
    windowStart.setDate(windowStart.getDate() - (windowDays - 1));

    while (left <= right && dated[left].date.getTime() < windowStart.getTime()) {
      left++;
    }

    const windowRows = dated.slice(left, right + 1);
    const count = windowRows.length;
    const recordIds = windowRows.map((r) => r.id).slice(0, 30);

    const evidence = { high: 0, medium: 0, low: 0 };
    for (const r of windowRows) {
      if (r.evidenceBand === "High") evidence.high++;
      else if (r.evidenceBand === "Medium") evidence.medium++;
      else evidence.low++;
    }

    peaks.push({
      windowStart: windowStart.toISOString().slice(0, 10),
      windowEnd: windowEnd.toISOString().slice(0, 10),
      count,
      recordIds,
      evidence,
    });
  }

  const peakWindows = peaks
    .sort((a, b) => b.count - a.count || b.windowEnd.localeCompare(a.windowEnd))
    .slice(0, topLimit);

  // Bucket series for light sparkline
  const seriesMap = new Map<string, number>();
  for (const r of dated) {
    const d = r.date;
    let key: string;
    if (bucketGranularity === "week") {
      const tmp = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
      const day = tmp.getUTCDay() || 7;
      tmp.setUTCDate(tmp.getUTCDate() - (day - 1)); // Monday of week
      key = tmp.toISOString().slice(0, 10);
    } else {
      // month
      key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    }
    seriesMap.set(key, (seriesMap.get(key) ?? 0) + 1);
  }

  const series = Array.from(seriesMap.entries())
    .sort((a, b) => (bucketGranularity === "month" ? a[0].localeCompare(b[0]) : a[0].localeCompare(b[0])))
    .map(([bucket, count]) => ({ bucket, count }));

  return {
    entityType: opts.entityType,
    entityId: opts.entityId,
    recordTypes: recordTypes ?? null,
    peakWindows,
    series,
  };
}

export async function getEdgeVolatility(opts: {
  fromType: EntityType;
  fromId: number;
  toType: EntityType;
  toId: number;
  relationType?: string;
  limitExamples?: number;
}) {
  const relFilter = opts.relationType ? [eq(relationships.relationType, opts.relationType as any)] : [];

  const rows = await db
    .select({
      recordId: relationships.recordId,
      date: records.date,
    })
    .from(relationships)
    .innerJoin(records, eq(relationships.recordId, records.id))
    .where(
      and(
        ...relFilter,
        eq(relationships.sourceEntityId, opts.fromId),
        eq(relationships.sourceEntityType, opts.fromType as any),
        eq(relationships.targetEntityId, opts.toId),
        eq(relationships.targetEntityType, opts.toType as any),
      ),
    );

  const dated = rows
    .map((r) => ({ recordId: r.recordId, dayKey: recordDayKey(r.date ? new Date(r.date) : null) }))
    .filter((r) => r.recordId != null && r.dayKey != null) as Array<{ recordId: number; dayKey: string }>;

  const years = new Set<string>();
  for (const d of dated) {
    years.add(d.dayKey.slice(0, 4));
  }

  const occurrenceCount = dated.length;
  const distinctYearCount = years.size;
  const volatilityLabel = distinctYearCount >= 2 ? "Recurring" : "Single instance";

  const examples = dated
    .slice(0, Math.max(1, opts.limitExamples ?? 5))
    .map((d) => d.recordId);

  return {
    fromType: opts.fromType,
    fromId: opts.fromId,
    toType: opts.toType,
    toId: opts.toId,
    relationType: opts.relationType ?? null,
    occurrenceCount,
    distinctYearCount,
    volatilityLabel,
    exampleRecordIds: examples,
  };
}

function getEntityFilter(entityType: EntityType, entityId: number) {
  switch (entityType) {
    case "person":
      return eq(records.personId, entityId);
    case "organisation":
      return eq(records.organisationId, entityId);
    case "appg":
      return eq(records.appgId, entityId);
    default:
      // defensive; should never happen
      return sql`true`;
  }
}

function getTimeCutoff(timeWindow: string | undefined) {
  if (!timeWindow || timeWindow === "all") return null;
  const now = new Date();
  const cutoff = new Date(now);
  if (timeWindow === "12m") cutoff.setFullYear(now.getFullYear() - 1);
  else if (timeWindow === "3y") cutoff.setFullYear(now.getFullYear() - 3);
  else return null;
  return cutoff;
}

function monthKeyUTC(d: Date) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function dayKeyUTC(d: Date) {
  return d.toISOString().slice(0, 10);
}

export async function getTimelineCombined(opts: {
  entityType: EntityType;
  entityId: number;
  recordTypes?: string[];
  timeWindow?: "all" | "12m" | "3y";
  limit?: number;
}) {
  const limit = opts.limit ?? 80;
  const recordTypes = opts.recordTypes && opts.recordTypes.length > 0 ? opts.recordTypes : undefined;
  const cutoff = getTimeCutoff(opts.timeWindow);

  const whereParts = [getEntityFilter(opts.entityType, opts.entityId)];
  if (recordTypes) whereParts.push(inArray(records.recordType, recordTypes as any));
  if (cutoff) whereParts.push(sql`${records.date} >= ${cutoff}`);

  const rows = await db
    .select({
      recordId: records.id,
      recordType: records.recordType,
      recordTitle: records.title,
      recordDate: records.date,
      reviewStatus: records.reviewStatus,
      directness: records.directness,
      rawRowId: records.rawSourceRowId,
      rawCreatedAt: sourceRecordsRaw.createdAt,
    })
    .from(records)
    .leftJoin(sourceRecordsRaw, eq(records.rawSourceRowId, sourceRecordsRaw.id))
    .where(and(...whereParts))
    .orderBy(sql`${records.date} DESC NULLS LAST`)
    .limit(500);

  const events: Array<
    | {
        kind: "record";
        dateKey: string;
        date: string;
        recordId: number;
        recordType: string;
        title: string;
        reviewStatus: string;
        directness: string;
      }
    | {
        kind: "raw";
        dateKey: string;
        date: string;
        recordId: number;
        rawRowId: number;
      }
  > = [];

  for (const r of rows) {
    if (r.recordDate) {
      const d = new Date(r.recordDate);
      if (!Number.isNaN(d.getTime())) {
        events.push({
          kind: "record",
          dateKey: dayKeyUTC(d),
          date: d.toISOString(),
          recordId: r.recordId,
          recordType: r.recordType,
          title: r.recordTitle,
          reviewStatus: r.reviewStatus,
          directness: r.directness,
        });
      }
    }

    if (r.rawRowId && r.rawCreatedAt) {
      const rd = new Date(r.rawCreatedAt);
      if (!Number.isNaN(rd.getTime())) {
        events.push({
          kind: "raw",
          dateKey: dayKeyUTC(rd),
          date: rd.toISOString(),
          recordId: r.recordId,
          rawRowId: r.rawRowId,
        });
      }
    }
  }

  events.sort((a, b) => b.date.localeCompare(a.date));
  return { entityType: opts.entityType, entityId: opts.entityId, events: events.slice(0, limit) };
}

export async function getRoleSwitching(opts: {
  entityType: EntityType;
  entityId: number;
  recordTypes?: string[];
  timeWindow?: "all" | "12m" | "3y";
  bucket?: "month";
  limitBuckets?: number;
}) {
  const cutoff = getTimeCutoff(opts.timeWindow);
  const bucket = opts.bucket ?? "month";
  const limitBuckets = opts.limitBuckets ?? 24;

  const recordTypes = opts.recordTypes && opts.recordTypes.length > 0 ? opts.recordTypes : undefined;
  const whereParts = [getEntityFilter(opts.entityType, opts.entityId)];
  if (recordTypes) whereParts.push(inArray(records.recordType, recordTypes as any));
  if (cutoff) whereParts.push(sql`${records.date} >= ${cutoff}`);

  const rows = await db
    .select({
      recordType: records.recordType,
      recordDate: records.date,
    })
    .from(records)
    .where(and(...whereParts))
    .orderBy(sql`${records.date} DESC NULLS LAST`)
    .limit(4000);

  const bucketCounts = new Map<string, Record<string, number>>();
  for (const r of rows) {
    if (!r.recordDate) continue;
    const d = new Date(r.recordDate);
    if (Number.isNaN(d.getTime())) continue;
    const key = bucket === "month" ? monthKeyUTC(d) : monthKeyUTC(d);
    const existing = bucketCounts.get(key) ?? {};
    existing[r.recordType] = (existing[r.recordType] ?? 0) + 1;
    bucketCounts.set(key, existing);
  }

  // Sort newest -> oldest, then cut to limit.
  const buckets = Array.from(bucketCounts.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, limitBuckets)
    .reverse(); // UI tends to read left-to-right

  return {
    entityType: opts.entityType,
    entityId: opts.entityId,
    bucket,
    buckets: buckets.map(([bucketKey, counts]) => ({ bucketKey, counts })),
  };
}

export async function getTemporalGaps(opts: {
  entityType: EntityType;
  entityId: number;
  recordTypes?: string[];
  timeWindow?: "all" | "12m" | "3y";
  limitPerType?: number;
}) {
  const cutoff = getTimeCutoff(opts.timeWindow);
  const limitPerType = opts.limitPerType ?? 5;

  const recordTypes = opts.recordTypes && opts.recordTypes.length > 0 ? opts.recordTypes : undefined;
  const whereParts = [getEntityFilter(opts.entityType, opts.entityId)];
  if (recordTypes) whereParts.push(inArray(records.recordType, recordTypes as any));
  if (cutoff) whereParts.push(sql`${records.date} >= ${cutoff}`);

  const rows = await db
    .select({
      recordType: records.recordType,
      recordDate: records.date,
      recordId: records.id,
    })
    .from(records)
    .where(and(...whereParts))
    .orderBy(sql`${records.date} ASC NULLS LAST`)
    .limit(5000);

  const perType = new Map<string, Array<{ d: Date; id: number }>>();
  for (const r of rows) {
    if (!r.recordDate) continue;
    const d = new Date(r.recordDate);
    if (Number.isNaN(d.getTime())) continue;
    const list = perType.get(r.recordType) ?? [];
    list.push({ d, id: r.recordId });
    perType.set(r.recordType, list);
  }

  const gaps: Array<{
    recordType: string;
    occurrences: number;
    largestGapDays: number | null;
    largestGap: { from: string; to: string } | null;
    topGaps: Array<{ from: string; to: string; gapDays: number }>;
  }> = [];

  for (const [recordType, dates] of perType.entries()) {
    dates.sort((a, b) => a.d.getTime() - b.d.getTime());
    const gapsForType: Array<{ from: string; to: string; gapDays: number }> = [];
    for (let i = 1; i < dates.length; i++) {
      const prev = dates[i - 1].d;
      const cur = dates[i].d;
      const gapMs = cur.getTime() - prev.getTime();
      const gapDays = Math.round(gapMs / (1000 * 60 * 60 * 24));
      if (gapDays >= 0) {
        gapsForType.push({
          from: dayKeyUTC(prev),
          to: dayKeyUTC(cur),
          gapDays,
        });
      }
    }
    gapsForType.sort((a, b) => b.gapDays - a.gapDays || b.to.localeCompare(a.to));
    const topGaps = gapsForType.slice(0, limitPerType);
    const largest = topGaps[0] ?? null;
    gaps.push({
      recordType,
      occurrences: dates.length,
      largestGapDays: largest ? largest.gapDays : null,
      largestGap: largest ? { from: largest.from, to: largest.to } : null,
      topGaps,
    });
  }

  return {
    entityType: opts.entityType,
    entityId: opts.entityId,
    gaps,
  };
}

export async function getFilingBehaviour(opts: {
  entityType: EntityType;
  entityId: number;
  recordTypes?: string[];
  timeWindow?: "all" | "12m" | "3y";
}) {
  const cutoff = getTimeCutoff(opts.timeWindow);
  const recordTypes = opts.recordTypes && opts.recordTypes.length > 0 ? opts.recordTypes : undefined;

  const whereParts = [getEntityFilter(opts.entityType, opts.entityId)];
  if (recordTypes) whereParts.push(inArray(records.recordType, recordTypes as any));
  if (cutoff) whereParts.push(sql`${records.date} >= ${cutoff}`);

  const rows = await db
    .select({
      recordId: records.id,
      recordDate: records.date,
      rawCreatedAt: sourceRecordsRaw.createdAt,
    })
    .from(records)
    .leftJoin(sourceRecordsRaw, eq(records.rawSourceRowId, sourceRecordsRaw.id))
    .where(and(...whereParts))
    .limit(5000);

  const lagsDays: number[] = [];
  for (const r of rows) {
    if (!r.recordDate || !r.rawCreatedAt) continue;
    const rd = new Date(r.recordDate);
    const created = new Date(r.rawCreatedAt);
    if (Number.isNaN(rd.getTime()) || Number.isNaN(created.getTime())) continue;
    const lagMs = rd.getTime() - created.getTime();
    const lagDays = Math.round(lagMs / (1000 * 60 * 60 * 24));
    // we care about filing delay magnitude; negative lags are possible, but clamp to 0 for UX
    lagsDays.push(Math.max(0, lagDays));
  }

  lagsDays.sort((a, b) => a - b);
  const median = lagsDays.length
    ? lagsDays[Math.floor(lagsDays.length / 2)]
    : null;

  const buckets = {
    "0-1d": 0,
    "2-7d": 0,
    "8-30d": 0,
    "31d+": 0,
  } as Record<string, number>;

  for (const lag of lagsDays) {
    if (lag <= 1) buckets["0-1d"] += 1;
    else if (lag <= 7) buckets["2-7d"] += 1;
    else if (lag <= 30) buckets["8-30d"] += 1;
    else buckets["31d+"] += 1;
  }

  return {
    entityType: opts.entityType,
    entityId: opts.entityId,
    sampleCount: lagsDays.length,
    medianLagDays: median,
    buckets,
  };
}

