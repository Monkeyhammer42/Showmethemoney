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
  entityIdentities,
  entityDuplicateSuggestions,
} from "../schema/index.js";
import { eq, and, sql, isNull, asc } from "drizzle-orm";
import { extractEcRefFromEcCsvRow, normalizeEcRef } from "./ecRef.js";
import { appendRecordHistorySnapshot } from "./recordHistory.js";
import { slimRaw } from "./slimRaw.js";
import { upsertDerivedRecordEvent } from "./recordEvents.js";
import { ensureEntityIdentity } from "./entityIdentities.js";

export type RawRow = {
  rowIndex: number;
  rawData: string;
};

export type CanonicalRecordPayload = {
  title: string;
  summary?: string;
  recordType: "donation" | "interest" | "travel" | "appg_officer" | "appg_support" | "business_appointment" | "contract" | "meeting";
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
  recipientOrganisationId?: number | null;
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
        rawData: slimRaw(row.rawData),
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

/** Per-process cache: does this source still have records saved without an external key? */
const keylessCache = new Map<string, boolean>();
async function sourceHasKeylessRecords(sourceId: number, recordType: string): Promise<boolean> {
  const k = `${sourceId}:${recordType}`;
  const cached = keylessCache.get(k);
  if (cached !== undefined) return cached;
  const rows = await db
    .select({ id: records.id })
    .from(records)
    .where(
      and(
        eq(records.sourceId, sourceId),
        eq(records.recordType, recordType as CanonicalRecordPayload["recordType"]),
        isNull(records.externalId),
      ),
    )
    .limit(1);
  const has = rows.length > 0;
  keylessCache.set(k, has);
  return has;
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
    recipientOrganisationId: payload.recipientOrganisationId ?? null,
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
      await appendRecordHistorySnapshot(byExt[0].id, "upsertCanonicalRecord:external_id", baseUpdate);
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

  // 1b) Rows saved before they carried an external key (e.g. early RMFI interests): adopt an
  //     identical keyless row (same source, type, person, title, date and summary) instead of
  //     creating a duplicate. The update below then stores the key on it.
  if (extType && extId && (await sourceHasKeylessRecords(payload.sourceId, payload.recordType))) {
    const legacy = await db
      .select({ id: records.id })
      .from(records)
      .where(
        and(
          eq(records.sourceId, payload.sourceId),
          isNull(records.externalId),
          eq(records.recordType, payload.recordType),
          payload.personId != null ? eq(records.personId, payload.personId) : isNull(records.personId),
          eq(records.title, payload.title),
          payload.date ? eq(records.date, payload.date) : isNull(records.date),
          payload.summary != null ? eq(records.summary, payload.summary) : isNull(records.summary),
        ),
      )
      .limit(1);
    if (legacy.length > 0) {
      await appendRecordHistorySnapshot(legacy[0].id, "upsertCanonicalRecord:legacy_keyless", baseUpdate);
      await db
        .update(records)
        .set({
          ...baseUpdate,
          ...(payload.ecRef !== undefined ? { ecRef: ecRefNorm } : {}),
        })
        .where(eq(records.id, legacy[0].id));
      await finalizeRecordAfterWrite(legacy[0].id, payload);
      return { id: legacy[0].id, isNew: false };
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
      await appendRecordHistorySnapshot(existing[0].id, "upsertCanonicalRecord:raw_row", baseUpdate);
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
      await appendRecordHistorySnapshot(ecMatchId, "upsertCanonicalRecord:ec_ref", { ...baseUpdate, ecRef: ecRefNorm });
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
      recipientOrganisationId: payload.recipientOrganisationId ?? null,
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
  const updateData: Record<string, number> = {};

  if (entityRef.type === "person") {
    updateData.personId = entityRef.id;
  } else if (entityRef.type === "organisation") {
    updateData.organisationId = entityRef.id;
  } else {
    updateData.appgId = entityRef.id;
  }
  await appendRecordHistorySnapshot(recordId, "linkEntity", updateData);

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

/**
 * Strong, register-issued identifier for an entity, e.g.
 *   { type: "parliament_member_id", value: "4108" }
 *   { type: "ec_regulated_entity_id", value: "1234" }
 *   { type: "ec_donor_id", value: "5678" }
 *   { type: "companies_house_number", value: "01234567" }
 */
export type EntityStrongId = { type: string; value: string };

export type ResolveEntityResult = {
  id: number;
  slug: string;
  isNew: boolean;
  /** How the entity was resolved — "identifier" (verified key) or "name_in_source" (same exact name within one register). */
  matchedBy: "identifier" | "name_in_source" | "created";
};

/**
 * Normalised name used ONLY to (a) reuse an entity within the same register when no
 * identifier exists, and (b) flag possible duplicates across registers for review.
 * Honorifics are kept so "Lord Smith" and "Dr Smith" are never treated as the same.
 */
export function normaliseEntityName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

async function lookupIdentity(
  entityType: "person" | "organisation",
  ids: EntityStrongId[],
): Promise<number | null> {
  for (const sid of ids) {
    const v = sid.value.trim();
    if (!v) continue;
    const rows = await db
      .select({ entityId: entityIdentities.entityId })
      .from(entityIdentities)
      .where(
        and(
          eq(entityIdentities.entityType, entityType),
          eq(entityIdentities.identityType, sid.type),
          eq(entityIdentities.identityValue, v),
        ),
      )
      .limit(1);
    if (rows[0]) return rows[0].entityId;
  }
  return null;
}

async function uniqueSlug(table: typeof people | typeof organisations, base: string): Promise<string> {
  const root = base || "unnamed";
  for (let n = 1; n < 10_000; n++) {
    const candidate = n === 1 ? root : `${root}-${n}`;
    const hit = await db.select({ id: table.id }).from(table).where(eq(table.slug, candidate)).limit(1);
    if (!hit[0]) return candidate;
  }
  throw new Error(`Could not allocate unique slug for ${root}`);
}

const PERSON_TITLE_WORDS = new Set([
  "mr", "mrs", "ms", "miss", "mx", "dr", "prof", "professor", "sir", "dame", "lord", "lady", "baroness", "baron",
  "viscount", "earl", "the", "rt", "hon", "right", "honourable", "mp", "msp", "ms", "cbe", "obe", "mbe", "kc", "qc", "kbe", "dbe",
]);
const ORG_SUFFIX_WORDS = new Set(["ltd", "limited", "plc", "llp", "lp", "the", "co", "company", "uk", "group", "inc", "cic"]);

/**
 * Deliberately loose key used ONLY to flag possible duplicates for human review
 * (titles / company suffixes ignored). Never used to merge or to reuse an entity.
 */
export function looseDuplicateKey(entityType: "person" | "organisation", name: string): string {
  // Organisations include individual donors ("Mr Christopher Harborne"), so titles are ignored there too.
  const stop = entityType === "person" ? PERSON_TITLE_WORDS : new Set([...ORG_SUFFIX_WORDS, ...PERSON_TITLE_WORDS]);
  return normaliseEntityName(name)
    .split(" ")
    .filter((w) => w && !stop.has(w))
    .join(" ");
}

/**
 * Record that two entities have the same or very similar names. Never merges — an admin decides.
 */
export async function flagPossibleDuplicates(
  entityType: "person" | "organisation",
  newId: number,
  name: string,
  sourceId?: number | null,
): Promise<number> {
  const key = looseDuplicateKey(entityType, name);
  if (!key) return 0;
  const words = key.split(" ");
  const longest = words.reduce((a, b) => (b.length > a.length ? b : a), "");
  const table = entityType === "person" ? people : organisations;
  // Coarse database filter on the most distinctive word, then exact loose-key comparison here.
  const candidates = await db
    .select({ id: table.id, name: table.name })
    .from(table)
    .where(sql`${table.name} ilike ${"%" + longest + "%"}`)
    .limit(500);
  let flagged = 0;
  for (const other of candidates) {
    if (other.id === newId) continue;
    if (looseDuplicateKey(entityType, other.name) !== key) continue;
    const low = Math.min(other.id, newId);
    const high = Math.max(other.id, newId);
    await db
      .insert(entityDuplicateSuggestions)
      .values({
        entityType,
        entityIdLow: low,
        entityIdHigh: high,
        reason: `Same or very similar name ("${other.name}" / "${name}") — not merged automatically. Needs human review.`,
        confidenceBand: "low",
        sourceId: sourceId ?? null,
      })
      .onConflictDoNothing();
    flagged++;
  }
  return flagged;
}

type ResolveInput = {
  name: string;
  /** Register-issued identifiers. Matching on these is treated as verified. */
  ids?: EntityStrongId[];
  /**
   * Register the name came from (e.g. "electoral_commission:donor"). Without an identifier,
   * an entity is only reused when the EXACT same name already appeared in this same register.
   * Names are never matched across registers — cross-register matches are flagged instead.
   */
  nameScope: string;
  sourceId?: number | null;
};

async function resolveEntity(
  entityType: "person" | "organisation",
  input: ResolveInput,
  create: (slug: string) => Promise<{ id: number; slug: string }>,
): Promise<ResolveEntityResult> {
  const firstId = (input.ids ?? []).find((i) => i.value && String(i.value).trim());
  const lockKey = firstId
    ? `${entityType}:${firstId.type}=${String(firstId.value).trim()}`
    : `${entityType}:name_in:${input.nameScope}:${normaliseEntityName(input.name)}`;
  return withEntityLock(lockKey, () => resolveEntityUnlocked(entityType, input, create));
}

async function resolveEntityUnlocked(
  entityType: "person" | "organisation",
  input: ResolveInput,
  create: (slug: string) => Promise<{ id: number; slug: string }>,
): Promise<ResolveEntityResult> {
  const table = entityType === "person" ? people : organisations;
  const ids = (input.ids ?? []).filter((i) => i.value && String(i.value).trim());
  const nameKey = { type: `name_in:${input.nameScope}`, value: normaliseEntityName(input.name) };

  // 1. Verified identifier match.
  let foundId = await lookupIdentity(entityType, ids);
  // Parliament id is also stored directly on people.
  if (foundId == null && entityType === "person") {
    const pid = ids.find((i) => i.type === "parliament_member_id");
    if (pid && /^\d+$/.test(pid.value)) {
      const hit = await db.select({ id: people.id }).from(people).where(eq(people.parliamentMemberId, Number(pid.value))).limit(1);
      if (hit[0]) foundId = hit[0].id;
    }
  }
  if (foundId != null) {
    for (const sid of ids) await ensureEntityIdentity({ type: entityType, id: foundId }, sid.type, sid.value);
    const [row] = await db.select({ id: table.id, slug: table.slug }).from(table).where(eq(table.id, foundId)).limit(1);
    if (row) return { ...row, isNew: false, matchedBy: "identifier" };
  }

  // 2. No identifier: reuse only if this exact name already appeared in the SAME register
  //    AND that entity has no conflicting identifier of the types we hold.
  if (ids.length === 0 && nameKey.value) {
    const sameScope = await lookupIdentity(entityType, [nameKey]);
    if (sameScope != null) {
      const [row] = await db.select({ id: table.id, slug: table.slug }).from(table).where(eq(table.id, sameScope)).limit(1);
      if (row) return { ...row, isNew: false, matchedBy: "name_in_source" };
    }
  }

  // 3. Create a new entity and flag any same-name entities for human review.
  // Two rows with the same name can be created at the same moment (different IDs, so different
  // locks) and pick the same free slug; on that clash, pick again.
  let created: { id: number; slug: string } | null = null;
  for (let attempt = 0; !created; attempt++) {
    const slug = await uniqueSlug(table, slugify(input.name));
    try {
      created = await create(slug);
    } catch (e) {
      const code = (e as { code?: string; cause?: { code?: string } }).code ?? (e as { cause?: { code?: string } }).cause?.code;
      if (code !== "23505" || attempt >= 5) throw e;
      await new Promise((r) => setTimeout(r, 50 + Math.random() * 200));
    }
  }
  for (const sid of ids) await ensureEntityIdentity({ type: entityType, id: created.id }, sid.type, sid.value);
  // Only claim the name-in-register key when no identifier exists; with identifiers, two
  // different people in the same register can legitimately share a name.
  if (ids.length === 0 && nameKey.value) {
    await ensureEntityIdentity({ type: entityType, id: created.id }, nameKey.type, nameKey.value, "low");
  }
  await flagPossibleDuplicates(entityType, created.id, input.name, input.sourceId);
  return { ...created, isNew: true, matchedBy: "created" };
}

export async function findOrCreatePerson(data: {
  name: string;
  party?: string;
  chamber?: string;
  constituency?: string;
  ids?: EntityStrongId[];
  nameScope?: string;
  sourceId?: number | null;
}): Promise<ResolveEntityResult> {
  const pid = data.ids?.find((i) => i.type === "parliament_member_id");
  return resolveEntity(
    "person",
    { name: data.name, ids: data.ids, nameScope: data.nameScope ?? "unscoped", sourceId: data.sourceId },
    async (slug) => {
      const [created] = await db
        .insert(people)
        .values({
          name: data.name,
          slug,
          party: data.party ?? null,
          chamber: data.chamber ?? null,
          constituency: data.constituency ?? null,
          parliamentMemberId: pid && /^\d+$/.test(pid.value) ? Number(pid.value) : null,
        })
        .returning({ id: people.id, slug: people.slug });
      return created;
    },
  );
}

export async function findOrCreateOrganisation(data: {
  name: string;
  orgType?: string;
  companiesHouseId?: string;
  ids?: EntityStrongId[];
  nameScope?: string;
  sourceId?: number | null;
}): Promise<ResolveEntityResult> {
  const ids = [...(data.ids ?? [])];
  const ch = normaliseCompanyNumber(data.companiesHouseId);
  if (ch && !ids.some((i) => i.type === "companies_house_number")) ids.push({ type: "companies_house_number", value: ch });
  return resolveEntity(
    "organisation",
    { name: data.name, ids, nameScope: data.nameScope ?? "unscoped", sourceId: data.sourceId },
    async (slug) => {
      const [created] = await db
        .insert(organisations)
        .values({
          name: data.name,
          slug,
          orgType: data.orgType ?? null,
          companiesHouseId: ch,
        })
        .returning({ id: organisations.id, slug: organisations.slug });
      return created;
    },
  );
}

/** Companies House numbers are 8 chars; registers often drop leading zeros. */
export function normaliseCompanyNumber(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim().toUpperCase().replace(/\s+/g, "");
  if (!v || !/^[A-Z0-9]{1,8}$/.test(v)) return null;
  return /^\d+$/.test(v) ? v.padStart(8, "0") : v.length < 8 ? v.slice(0, 2) + v.slice(2).padStart(6, "0") : v;
}

export async function findOrCreateAppg(data: {
  name: string;
  purpose?: string;
  category?: string;
}): Promise<{ id: number; slug: string; isNew: boolean }> {
  // Locked so two rows imported at the same time can't both create the same group.
  return withEntityLock(`appg:${slugify(data.name)}`, () => findOrCreateAppgUnlocked(data));
}

async function findOrCreateAppgUnlocked(data: {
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

/**
 * Mark this source's records that the latest full read did not include as no longer listed
 * (is_active = false). Nothing is deleted: the record keeps its first-seen and last-seen dates,
 * so profiles can say "declared from X, no longer on the register since Y".
 * Skips when the read looks incomplete (fewer than half the currently listed records), so a
 * partial download never retires the whole register.
 */
export async function retireUnseenRecords(sourceId: number, seenSince: Date, seenCount: number): Promise<number> {
  const { rows } = await pool.query(
    `select count(*)::int as n from records where source_id = $1 and is_active`,
    [sourceId],
  );
  const listed = rows[0]?.n ?? 0;
  if (seenCount === 0 || seenCount < listed / 2) {
    console.warn(`Not marking old records: only ${seenCount} read vs ${listed} listed, the read may be incomplete.`);
    return 0;
  }
  const res = await pool.query(
    `update records set is_active = false, updated_at = now()
      where source_id = $1 and is_active and (last_seen_at is null or last_seen_at < $2)`,
    [sourceId, seenSince],
  );
  return res.rowCount ?? 0;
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
      .where(and(eq(sources.url, data.url), eq(sources.sourceType, data.sourceType)))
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

/**
 * Electoral Commission recipients that are not individuals (parties, members' associations,
 * third-party campaigners…) used to be stored as people. If a person row exists for this
 * regulated-entity id, turn it into an organisation: move the identifier, repoint that
 * person's records to the new organisation as recipient, then remove the empty person row.
 * Safe to call repeatedly; does nothing once converted.
 */
export async function convertEcRecipientPersonToOrganisation(
  regulatedEntityId: string,
  orgType: string | undefined,
): Promise<number | null> {
  const v = regulatedEntityId.trim();
  if (!v) return null;
  const [ident] = await db
    .select({ id: entityIdentities.id, entityId: entityIdentities.entityId })
    .from(entityIdentities)
    .where(
      and(
        eq(entityIdentities.entityType, "person"),
        eq(entityIdentities.identityType, "ec_regulated_entity_id"),
        eq(entityIdentities.identityValue, v),
      ),
    )
    .limit(1);
  if (!ident) return null;
  const personId = ident.entityId;
  const [person] = await db.select({ name: people.name }).from(people).where(eq(people.id, personId)).limit(1);
  if (!person) return null;

  const slug = await uniqueSlug(organisations, slugify(person.name));
  const [org] = await db
    .insert(organisations)
    .values({ name: person.name, slug, orgType: orgType ?? null })
    .returning({ id: organisations.id });

  await db
    .update(entityIdentities)
    .set({ entityType: "organisation", entityId: org.id })
    .where(eq(entityIdentities.id, ident.id));
  await db
    .update(records)
    .set({ recipientOrganisationId: org.id, personId: null, updatedAt: new Date() })
    .where(eq(records.personId, personId));

  // Remove the now-empty person (and bookkeeping rows that only pointed at it).
  try {
    await db.execute(sql`delete from entity_identities where entity_type = 'person' and entity_id = ${personId}`);
    await db.execute(
      sql`delete from entity_duplicate_suggestions where entity_type = 'person' and (entity_id_low = ${personId} or entity_id_high = ${personId})`,
    );
    await db.execute(
      sql`delete from entity_links where (from_entity_type = 'person' and from_entity_id = ${personId}) or (to_entity_type = 'person' and to_entity_id = ${personId})`,
    );
    await db.execute(
      sql`delete from relationships where (source_entity_type = 'person' and source_entity_id = ${personId}) or (target_entity_type = 'person' and target_entity_id = ${personId})`,
    );
    await db.delete(people).where(eq(people.id, personId));
  } catch (err) {
    console.warn(
      `[EC ingest] Converted person ${personId} to organisation ${org.id} but could not delete the old person row:`,
      err instanceof Error ? err.message : err,
    );
  }
  return org.id;
}


/**
 * How many rows an importer processes at once. Most import time is spent waiting for the
 * database over the network, so a few rows in parallel is much faster. IMPORT_CONCURRENCY=1
 * restores one-at-a-time.
 */
export function importConcurrency(): number {
  const n = Number(process.env.IMPORT_CONCURRENCY ?? 6);
  return Number.isFinite(n) && n >= 1 ? Math.min(Math.floor(n), 16) : 6;
}

/** Runs fn over items with at most `concurrency` running at once (keeps item order for indexes). */
export async function forEachConcurrent<T>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i], i);
    }
  });
  await Promise.all(workers);
}

/** Serialises work per key, so two rows naming the same entity never create it twice. */
const entityLocks = new Map<string, Promise<void>>();
async function withEntityLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = entityLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const mine = new Promise<void>((r) => (release = r));
  const chained = prev.then(() => mine);
  entityLocks.set(key, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (entityLocks.get(key) === chained) entityLocks.delete(key);
  }
}
