import { db, pool } from "../index.js";
import {
  sources,
  sourceRecordsRaw,
  records,
  donationDetails,
  interestDetails,
  travelDetails,
  appgOfficerDetails,
  appgSupportDetails,
  people,
  organisations,
  appgs,
  relationships,
} from "../schema/index.js";
import { eq, and, sql, isNull, asc } from "drizzle-orm";
import { extractEcRefFromEcCsvRow, normalizeEcRef } from "./ecRef.js";
import { appendRecordHistorySnapshot } from "./recordHistory.js";
import { upsertDerivedRecordEvent } from "./recordEvents.js";
import { ensureEntityIdentity } from "./entityIdentities.js";

export type RawRow = {
  rowIndex: number;
  rawData: string;
};

export type CanonicalRecordPayload = {
  title: string;
  summary?: string;
  recordType: "donation" | "interest" | "travel" | "appg_officer" | "appg_support";
  date?: Date;
  amount?: string;
  reviewStatus?: "unreviewed" | "auto_ingested" | "human_checked" | "disputed" | "corrected";
  directness?: "direct" | "inferred";
  confidenceBand?: "low" | "medium" | "high";
  sourceId: number;
  rawSourceRowId?: number;
  /** Register reference (e.g. Electoral Commission) — distinguishes otherwise similar rows. */
  ecRef?: string | null;
  /** Stable id for idempotent re-imports (RMFI interest id, APPG hash, etc.). */
  externalId?: string | null;
  externalIdType?: string | null;
  parseVersion?: string | null;
  parseConfidence?: number | null;
  personId?: number;
  organisationId?: number;
  appgId?: number;
};

const EC_EXTERNAL_ID_TYPE = "electoral_commission_ref";

function resolveExternalKeys(
  payload: CanonicalRecordPayload,
  ecRefNorm: string | null,
): { type: string | null; id: string | null } {
  const extType = payload.externalIdType?.trim() || null;
  const extId = payload.externalId?.trim() || null;
  if (extType && extId) return { type: extType, id: extId };
  if (payload.recordType === "donation" && ecRefNorm) {
    return { type: EC_EXTERNAL_ID_TYPE, id: ecRefNorm };
  }
  return { type: extType, id: extId };
}

export type DonationDetailPayload = {
  recordId: number;
  donorName: string;
  donorType?: string;
  amount: string;
  receivedDate?: Date;
  acceptedDate?: Date;
};

export type InterestDetailPayload = {
  recordId: number;
  interestType: string;
  description?: string;
  registeredDate?: Date;
};

export type TravelDetailPayload = {
  recordId: number;
  destination: string;
  purpose?: string;
  cost?: string;
  sponsor?: string;
  travelDates?: string;
};

export type AppgOfficerDetailPayload = {
  recordId: number;
  role: string;
  appointedDate?: Date;
};

export type AppgSupportDetailPayload = {
  recordId: number;
  supportType: string;
  value?: string;
  provider?: string;
};

export type EntityRef =
  | { type: "person"; id: number }
  | { type: "organisation"; id: number }
  | { type: "appg"; id: number };

export async function fetchAndStoreRaw(
  sourceId: number,
  rows: RawRow[]
): Promise<{ rawRowIds: number[] }> {
  const rawRowIds: number[] = [];
  for (const row of rows) {
    const [inserted] = await db
      .insert(sourceRecordsRaw)
      .values({
        sourceId,
        rawData: row.rawData,
        rowIndex: row.rowIndex,
      })
      .returning({ id: sourceRecordsRaw.id });
    rawRowIds.push(inserted.id);
  }
  return { rawRowIds };
}

/** Same keying as EC CSV ingest: object keys → normKey (lowercase, no spaces). */
function normRowFromRawJsonString(raw: string | null): Record<string, string> {
  let parsed: Record<string, string>;
  try {
    parsed = JSON.parse(String(raw ?? "{}")) as Record<string, string>;
  } catch {
    return {};
  }
  const norm: Record<string, string> = {};
  for (const [k, v] of Object.entries(parsed)) {
    norm[k.trim().toLowerCase().replace(/\s+/g, "")] = v;
  }
  return norm;
}

/**
 * Find an existing donation row for this source whose raw JSON contains the same EC ref
 * but `records.ec_ref` was never populated (e.g. pre-backfill). Bounded scan to avoid full-table cost.
 */
async function findExistingDonationIdByEcRefInRaw(
  sourceId: number,
  ecRefNorm: string,
  opts?: { maxScan?: number },
): Promise<number | null> {
  const maxScan = opts?.maxScan ?? 8_000;
  const candidates = await db
    .select({ id: records.id, rawData: sourceRecordsRaw.rawData })
    .from(records)
    .innerJoin(sourceRecordsRaw, eq(records.rawSourceRowId, sourceRecordsRaw.id))
    .where(
      and(
        eq(records.sourceId, sourceId),
        eq(records.recordType, "donation"),
        isNull(records.ecRef),
      ),
    )
    .orderBy(asc(records.id))
    .limit(maxScan);

  const want = ecRefNorm.toLowerCase();
  for (const row of candidates) {
    const extracted = normalizeEcRef(extractEcRefFromEcCsvRow(normRowFromRawJsonString(row.rawData ? String(row.rawData) : null)));
    if (extracted && extracted.toLowerCase() === want) {
      return row.id;
    }
  }
  return null;
}

async function finalizeRecordAfterWrite(
  recordId: number,
  payload: CanonicalRecordPayload,
): Promise<void> {
  await upsertDerivedRecordEvent({
    recordId,
    sourceId: payload.sourceId,
    occurredAt: payload.date ?? null,
    recordType: payload.recordType,
  });
}

export async function upsertCanonicalRecord(
  payload: CanonicalRecordPayload
): Promise<{ id: number; isNew: boolean }> {
  const ecRefNorm = normalizeEcRef(payload.ecRef ?? undefined);
  const { type: extType, id: extId } = resolveExternalKeys(payload, ecRefNorm);

  const baseUpdate = {
    title: payload.title,
    summary: payload.summary ?? null,
    recordType: payload.recordType,
    date: payload.date ?? null,
    amount: payload.amount ?? null,
    directness: payload.directness ?? "direct",
    confidenceBand: payload.confidenceBand ?? "medium",
    personId: payload.personId ?? null,
    organisationId: payload.organisationId ?? null,
    appgId: payload.appgId ?? null,
    rawSourceRowId: payload.rawSourceRowId ?? null,
    lastSeenAt: new Date(),
    isActive: true,
    parseVersion: payload.parseVersion ?? null,
    parseConfidence:
      payload.parseConfidence != null ? String(payload.parseConfidence) : null,
    externalId: extId,
    externalIdType: extType,
    updatedAt: new Date(),
  };

  // 1) Stable external key (RMFI / APPG / EC dual-write)
  if (extType && extId) {
    const byExt = await db
      .select({ id: records.id })
      .from(records)
      .where(
        and(
          eq(records.sourceId, payload.sourceId),
          eq(records.externalIdType, extType),
          eq(records.externalId, extId),
        ),
      )
      .limit(1);

    if (byExt.length > 0) {
      await appendRecordHistorySnapshot(byExt[0].id, "upsertCanonicalRecord:external_id");
      await db
        .update(records)
        .set({
          ...baseUpdate,
          ...(payload.ecRef !== undefined ? { ecRef: ecRefNorm } : {}),
        })
        .where(eq(records.id, byExt[0].id));
      await finalizeRecordAfterWrite(byExt[0].id, payload);
      return { id: byExt[0].id, isNew: false };
    }
  }

  // 2) Same-run / legacy raw row pointer
  if (payload.rawSourceRowId) {
    const existing = await db
      .select({ id: records.id })
      .from(records)
      .where(
        and(
          eq(records.sourceId, payload.sourceId),
          eq(records.rawSourceRowId, payload.rawSourceRowId),
        ),
      )
      .limit(1);

    if (existing.length > 0) {
      await appendRecordHistorySnapshot(existing[0].id, "upsertCanonicalRecord:raw_row");
      await db
        .update(records)
        .set({
          ...baseUpdate,
          ...(payload.ecRef !== undefined ? { ecRef: ecRefNorm } : {}),
        })
        .where(eq(records.id, existing[0].id));
      await finalizeRecordAfterWrite(existing[0].id, payload);
      return { id: existing[0].id, isNew: false };
    }
  }

  // 3) EC donation: match by ec_ref column + raw fallback (legacy rows)
  if (ecRefNorm) {
    const existingByEc = await db
      .select({ id: records.id })
      .from(records)
      .where(
        and(
          eq(records.sourceId, payload.sourceId),
          sql`trim(coalesce(${records.ecRef}, '')) <> ''`,
          sql`lower(trim(${records.ecRef})) = lower(${ecRefNorm})`,
        ),
      )
      .limit(1);

    const fromEcColumn = existingByEc[0]?.id ?? null;
    const fromRawFallback =
      fromEcColumn == null
        ? await findExistingDonationIdByEcRefInRaw(payload.sourceId, ecRefNorm)
        : null;
    const ecMatchId = fromEcColumn ?? fromRawFallback;

    if (ecMatchId != null) {
      await appendRecordHistorySnapshot(ecMatchId, "upsertCanonicalRecord:ec_ref");
      await db
        .update(records)
        .set({
          ...baseUpdate,
          ecRef: ecRefNorm,
        })
        .where(eq(records.id, ecMatchId));
      await finalizeRecordAfterWrite(ecMatchId, payload);
      return { id: ecMatchId, isNew: false };
    }
  }

  const [inserted] = await db
    .insert(records)
    .values({
      title: payload.title,
      summary: payload.summary ?? null,
      recordType: payload.recordType,
      date: payload.date ?? null,
      amount: payload.amount ?? null,
      reviewStatus: payload.reviewStatus ?? "auto_ingested",
      directness: payload.directness ?? "direct",
      confidenceBand: payload.confidenceBand ?? "medium",
      sourceId: payload.sourceId,
      rawSourceRowId: payload.rawSourceRowId ?? null,
      ecRef: ecRefNorm,
      externalId: extId,
      externalIdType: extType,
      lastSeenAt: new Date(),
      isActive: true,
      parseVersion: payload.parseVersion ?? null,
      parseConfidence:
        payload.parseConfidence != null ? String(payload.parseConfidence) : null,
      personId: payload.personId ?? null,
      organisationId: payload.organisationId ?? null,
      appgId: payload.appgId ?? null,
    })
    .returning({ id: records.id });

  await finalizeRecordAfterWrite(inserted.id, payload);
  return { id: inserted.id, isNew: true };
}

export async function insertDonationDetail(payload: DonationDetailPayload): Promise<void> {
  await db.insert(donationDetails).values({
    recordId: payload.recordId,
    donorName: payload.donorName,
    donorType: payload.donorType ?? null,
    amount: payload.amount,
    receivedDate: payload.receivedDate ?? null,
    acceptedDate: payload.acceptedDate ?? null,
  });
}

export async function upsertDonationDetail(
  payload: DonationDetailPayload,
): Promise<void> {
  const existing = await db
    .select({ id: donationDetails.id })
    .from(donationDetails)
    .where(eq(donationDetails.recordId, payload.recordId))
    .limit(1);

  if (existing.length > 0) {
    await db
      .update(donationDetails)
      .set({
        donorName: payload.donorName,
        donorType: payload.donorType ?? null,
        amount: payload.amount,
        receivedDate: payload.receivedDate ?? null,
        acceptedDate: payload.acceptedDate ?? null,
      })
      .where(eq(donationDetails.recordId, payload.recordId));
    return;
  }

  await insertDonationDetail(payload);
}

export async function insertInterestDetail(payload: InterestDetailPayload): Promise<void> {
  await db.insert(interestDetails).values({
    recordId: payload.recordId,
    interestType: payload.interestType,
    description: payload.description ?? null,
    registeredDate: payload.registeredDate ?? null,
  });
}

export async function upsertInterestDetail(payload: InterestDetailPayload): Promise<void> {
  // There may be at most one interest detail row per recordId in practice.
  // If multiple exist, we update them all to avoid stale "Unknown date" UI.
  const existing = await db
    .select({ id: interestDetails.id })
    .from(interestDetails)
    .where(eq(interestDetails.recordId, payload.recordId))
    .limit(1);

  if (existing.length > 0) {
    await db
      .update(interestDetails)
      .set({
        interestType: payload.interestType,
        description: payload.description ?? null,
        registeredDate: payload.registeredDate ?? null,
      })
      .where(eq(interestDetails.recordId, payload.recordId));
    return;
  }

  await insertInterestDetail(payload);
}

export async function insertTravelDetail(payload: TravelDetailPayload): Promise<void> {
  await db.insert(travelDetails).values({
    recordId: payload.recordId,
    destination: payload.destination,
    purpose: payload.purpose ?? null,
    cost: payload.cost ?? null,
    sponsor: payload.sponsor ?? null,
    travelDates: payload.travelDates ?? null,
  });
}

export async function upsertTravelDetail(payload: TravelDetailPayload): Promise<void> {
  const existing = await db
    .select({ id: travelDetails.id })
    .from(travelDetails)
    .where(eq(travelDetails.recordId, payload.recordId))
    .limit(1);

  if (existing.length > 0) {
    await db
      .update(travelDetails)
      .set({
        destination: payload.destination,
        purpose: payload.purpose ?? null,
        cost: payload.cost ?? null,
        sponsor: payload.sponsor ?? null,
        travelDates: payload.travelDates ?? null,
      })
      .where(eq(travelDetails.recordId, payload.recordId));
    return;
  }

  await insertTravelDetail(payload);
}

export async function insertAppgOfficerDetail(payload: AppgOfficerDetailPayload): Promise<void> {
  await db.insert(appgOfficerDetails).values({
    recordId: payload.recordId,
    role: payload.role,
    appointedDate: payload.appointedDate ?? null,
  });
}

export async function insertAppgSupportDetail(payload: AppgSupportDetailPayload): Promise<void> {
  await db.insert(appgSupportDetails).values({
    recordId: payload.recordId,
    supportType: payload.supportType,
    value: payload.value ?? null,
    provider: payload.provider ?? null,
  });
}

export async function linkEntity(recordId: number, entityRef: EntityRef): Promise<void> {
  await appendRecordHistorySnapshot(recordId, "linkEntity");
  const updateData: Record<string, number> = {};

  if (entityRef.type === "person") {
    updateData.personId = entityRef.id;
  } else if (entityRef.type === "organisation") {
    updateData.organisationId = entityRef.id;
  } else {
    updateData.appgId = entityRef.id;
  }

  await db
    .update(records)
    .set({ ...updateData, lastSeenAt: new Date(), updatedAt: new Date() })
    .where(eq(records.id, recordId));
}

export async function linkEntityWithRelationship(
  recordId: number,
  sourceId: number,
  entityRef: EntityRef,
  opts: {
    relationType:
      | "donated_to"
      | "received_donation_from"
      | "has_interest_in"
      | "officer_of"
      | "director_of"
      | "psc_of"
      | "supports_appg"
      | "sponsored_travel_for"
      | "lobbied_by"
      | "associated_with";
    label?: string;
    directness?: "direct" | "inferred";
    confidenceBand?: "low" | "medium" | "high";
  }
): Promise<void> {
  await linkEntity(recordId, entityRef);

  let sourceEntityType: "person" | "organisation" | "appg";
  let sourceEntityId: number;

  if (entityRef.type === "person") {
    sourceEntityType = "person";
    sourceEntityId = entityRef.id;
  } else if (entityRef.type === "organisation") {
    sourceEntityType = "organisation";
    sourceEntityId = entityRef.id;
  } else {
    sourceEntityType = "appg";
    sourceEntityId = entityRef.id;
  }

  await db.insert(relationships).values({
    relationType: opts.relationType,
    sourceEntityId,
    sourceEntityType,
    targetEntityId: recordId,
    targetEntityType: "person",
    recordId,
    sourceId,
    directness: opts.directness ?? "direct",
    confidenceBand: opts.confidenceBand ?? "medium",
    reviewStatus: "auto_ingested",
    label: opts.label ?? null,
  });
}

export async function findOrCreatePerson(data: {
  name: string;
  party?: string;
  chamber?: string;
  constituency?: string;
}): Promise<{ id: number; slug: string; isNew: boolean }> {
  const slug = slugify(data.name);

  const existing = await db
    .select({ id: people.id, slug: people.slug })
    .from(people)
    .where(eq(people.slug, slug))
    .limit(1);

  if (existing.length > 0) {
    await ensureEntityIdentity(
      { type: "person", id: existing[0].id },
      "people_slug",
      existing[0].slug,
    );
    return { id: existing[0].id, slug: existing[0].slug, isNew: false };
  }

  const [created] = await db
    .insert(people)
    .values({
      name: data.name,
      slug,
      party: data.party ?? null,
      chamber: data.chamber ?? null,
      constituency: data.constituency ?? null,
    })
    .returning({ id: people.id, slug: people.slug });

  await ensureEntityIdentity({ type: "person", id: created.id }, "people_slug", created.slug);
  return { id: created.id, slug: created.slug, isNew: true };
}

export async function findOrCreateOrganisation(data: {
  name: string;
  orgType?: string;
  companiesHouseId?: string;
}): Promise<{ id: number; slug: string; isNew: boolean }> {
  const slug = slugify(data.name);

  const existing = await db
    .select({ id: organisations.id, slug: organisations.slug })
    .from(organisations)
    .where(eq(organisations.slug, slug))
    .limit(1);

  if (existing.length > 0) {
    await ensureEntityIdentity(
      { type: "organisation", id: existing[0].id },
      "organisation_slug",
      existing[0].slug,
    );
    return { id: existing[0].id, slug: existing[0].slug, isNew: false };
  }

  const [created] = await db
    .insert(organisations)
    .values({
      name: data.name,
      slug,
      orgType: data.orgType ?? null,
      companiesHouseId: data.companiesHouseId ?? null,
    })
    .returning({ id: organisations.id, slug: organisations.slug });

  await ensureEntityIdentity(
    { type: "organisation", id: created.id },
    "organisation_slug",
    created.slug,
  );
  return { id: created.id, slug: created.slug, isNew: true };
}

export async function findOrCreateAppg(data: {
  name: string;
  purpose?: string;
  category?: string;
}): Promise<{ id: number; slug: string; isNew: boolean }> {
  const slug = slugify(data.name);

  const existing = await db
    .select({ id: appgs.id, slug: appgs.slug })
    .from(appgs)
    .where(eq(appgs.slug, slug))
    .limit(1);

  if (existing.length > 0) {
    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (data.purpose) updates.purpose = data.purpose;
    if (data.category) updates.category = data.category;

    await db.update(appgs).set(updates).where(eq(appgs.id, existing[0].id));

    await ensureEntityIdentity(
      { type: "appg", id: existing[0].id },
      "appg_slug",
      existing[0].slug,
    );
    return { id: existing[0].id, slug: existing[0].slug, isNew: false };
  }

  const [created] = await db
    .insert(appgs)
    .values({
      name: data.name,
      slug,
      purpose: data.purpose ?? null,
      category: data.category ?? null,
    })
    .returning({ id: appgs.id, slug: appgs.slug });

  await ensureEntityIdentity({ type: "appg", id: created.id }, "appg_slug", created.slug);
  return { id: created.id, slug: created.slug, isNew: true };
}

export async function touchSourceSuccess(sourceId: number): Promise<void> {
  await db
    .update(sources)
    .set({ lastSuccessAt: new Date(), updatedAt: new Date() })
    .where(eq(sources.id, sourceId));
}

export async function getOrCreateSource(data: {
  name: string;
  sourceType: "register_of_interests" | "electoral_commission" | "companies_house" | "parliamentary_record" | "appg_register" | "lobbying_register" | "manual_entry" | "other";
  url?: string;
  excerpt?: string;
}): Promise<{ id: number; isNew: boolean }> {
  if (data.url) {
    const existing = await db
      .select({ id: sources.id })
      .from(sources)
      .where(eq(sources.url, data.url))
      .limit(1);

    if (existing.length > 0) {
      // Refresh source metadata for recurring imports so UI "received time" stays current.
      await db
        .update(sources)
        .set({
          name: data.name,
          excerpt: data.excerpt ?? null,
          retrievedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(sources.id, existing[0].id));
      return { id: existing[0].id, isNew: false };
    }
  }

  const [created] = await db
    .insert(sources)
    .values({
      name: data.name,
      sourceType: data.sourceType,
      url: data.url ?? null,
      retrievedAt: new Date(),
      excerpt: data.excerpt ?? null,
      reviewStatus: "auto_ingested",
    })
    .returning({ id: sources.id });

  return { id: created.id, isNew: true };
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/['']/g, "")
    .replace(/\b(rt hon|mp|cbe|obe|mbe|sir|dame|lord|baroness|dr|prof)\b/gi, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");
}

export { insertIngestionStructuredError } from "./ingestionErrors.js";
export { ensureEntityIdentity } from "./entityIdentities.js";

export { db, pool };
