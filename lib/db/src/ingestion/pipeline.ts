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
import { eq, and, sql, isNotNull } from "drizzle-orm";
import { normalizeEcRef } from "./ecRef.js";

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
  personId?: number;
  organisationId?: number;
  appgId?: number;
};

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

export async function upsertCanonicalRecord(
  payload: CanonicalRecordPayload
): Promise<{ id: number; isNew: boolean }> {
  const ecRefNorm = normalizeEcRef(payload.ecRef ?? undefined);

  if (payload.rawSourceRowId) {
    const existing = await db
      .select({ id: records.id })
      .from(records)
      .where(
        and(
          eq(records.sourceId, payload.sourceId),
          eq(records.rawSourceRowId, payload.rawSourceRowId)
        )
      )
      .limit(1);

    if (existing.length > 0) {
      await db
        .update(records)
        .set({
          title: payload.title,
          summary: payload.summary ?? null,
          recordType: payload.recordType,
          date: payload.date ?? null,
          amount: payload.amount ?? null,
          directness: payload.directness ?? "direct",
          confidenceBand: payload.confidenceBand ?? "medium",
          ...(payload.ecRef !== undefined ? { ecRef: ecRefNorm } : {}),
          personId: payload.personId ?? null,
          organisationId: payload.organisationId ?? null,
          appgId: payload.appgId ?? null,
          updatedAt: new Date(),
        })
        .where(eq(records.id, existing[0].id));

      return { id: existing[0].id, isNew: false };
    }
  }

  // Same EC register id must map to one row; raw CSV rows change every run (new raw_source_row_id).
  if (ecRefNorm) {
    const existingByEc = await db
      .select({ id: records.id })
      .from(records)
      .where(
        and(
          eq(records.sourceId, payload.sourceId),
          isNotNull(records.ecRef),
          sql`lower(trim(${records.ecRef})) = lower(${ecRefNorm})`,
        ),
      )
      .limit(1);

    if (existingByEc.length > 0) {
      await db
        .update(records)
        .set({
          title: payload.title,
          summary: payload.summary ?? null,
          recordType: payload.recordType,
          date: payload.date ?? null,
          amount: payload.amount ?? null,
          directness: payload.directness ?? "direct",
          confidenceBand: payload.confidenceBand ?? "medium",
          ecRef: ecRefNorm,
          rawSourceRowId: payload.rawSourceRowId ?? null,
          personId: payload.personId ?? null,
          organisationId: payload.organisationId ?? null,
          appgId: payload.appgId ?? null,
          updatedAt: new Date(),
        })
        .where(eq(records.id, existingByEc[0].id));

      return { id: existingByEc[0].id, isNew: false };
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
      personId: payload.personId ?? null,
      organisationId: payload.organisationId ?? null,
      appgId: payload.appgId ?? null,
    })
    .returning({ id: records.id });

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

  await db.update(records).set(updateData).where(eq(records.id, recordId));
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

  return { id: created.id, slug: created.slug, isNew: true };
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

export { db, pool };
