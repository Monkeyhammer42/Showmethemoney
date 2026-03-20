import { db } from "../index";
import { records } from "../schema/records";
import { people } from "../schema/people";
import { organisations } from "../schema/organisations";
import { appgs } from "../schema/appgs";
import {
  donationDetails,
  interestDetails,
  travelDetails,
  appgOfficerDetails,
  appgSupportDetails,
} from "../schema/record-details";
import { personLinkSuggestions } from "../schema/person-links";
import { relationships } from "../schema/relationships";
import { chPersonMatches } from "../schema/companies-house";
import { eq, and, sql, inArray, isNotNull, isNull } from "drizzle-orm";

export type VerificationReport = {
  duplicatePeople: Array<{ ids: number[]; names: string[]; slugs: string[] }>;
  duplicateOrganisations: Array<{ ids: number[]; names: string[]; slugs: string[]; companiesHouseIds: (string | null)[] }>;
  duplicateRecords: Array<{
    recordType: string;
    title: string;
    amount: string | null;
    sourceId: number;
    count: number;
    recordIds: number[];
  }>;
  orphanRecords: Array<{
    recordId: number;
    title: string;
    recordType: string;
    issue: "person" | "organisation" | "appg";
    missingId: number;
  }>;
  summary: {
    duplicatePeopleCount: number;
    duplicateOrgsCount: number;
    duplicateRecordGroupsCount: number;
    orphanRecordsCount: number;
  };
};

function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[^\w\s]/g, "")
    .trim();
}

/** Run all verification checks and return a report. */
export async function runVerification(opts?: {
  limitPeople?: number;
  limitOrgs?: number;
  limitRecordGroups?: number;
  limitOrphans?: number;
}): Promise<VerificationReport> {
  const limitPeople = opts?.limitPeople ?? 50;
  const limitOrgs = opts?.limitOrgs ?? 50;
  const limitRecordGroups = opts?.limitRecordGroups ?? 30;
  const limitOrphans = opts?.limitOrphans ?? 100;

  const [duplicatePeople, duplicateOrganisations, duplicateRecords, orphanRecords] = await Promise.all([
    findDuplicatePeople(limitPeople),
    findDuplicateOrganisations(limitOrgs),
    findDuplicateRecords(limitRecordGroups),
    findOrphanRecords(limitOrphans),
  ]);

  return {
    duplicatePeople,
    duplicateOrganisations,
    duplicateRecords,
    orphanRecords,
    summary: {
      duplicatePeopleCount: duplicatePeople.length,
      duplicateOrgsCount: duplicateOrganisations.length,
      duplicateRecordGroupsCount: duplicateRecords.length,
      orphanRecordsCount: orphanRecords.length,
    },
  };
}

/** People with same normalized name (potential duplicates). */
async function findDuplicatePeople(limit: number) {
  const all = await db.select({ id: people.id, name: people.name, slug: people.slug }).from(people);
  const byNormalized = new Map<string, Array<{ id: number; name: string; slug: string }>>();
  for (const p of all) {
    const key = normalizeName(p.name);
    if (!byNormalized.has(key)) byNormalized.set(key, []);
    byNormalized.get(key)!.push({ id: p.id, name: p.name, slug: p.slug });
  }
  const groups = Array.from(byNormalized.values())
    .filter((g) => g.length > 1)
    .slice(0, limit)
    .map((g) => ({
      ids: g.map((x) => x.id),
      names: g.map((x) => x.name),
      slugs: g.map((x) => x.slug),
    }));
  return groups;
}

/** Organisations with same name or same companiesHouseId. */
async function findDuplicateOrganisations(limit: number) {
  const all = await db
    .select({ id: organisations.id, name: organisations.name, slug: organisations.slug, companiesHouseId: organisations.companiesHouseId })
    .from(organisations);

  const byName = new Map<string, Array<{ id: number; name: string; slug: string; companiesHouseId: string | null }>>();
  const byChId = new Map<string, Array<{ id: number; name: string; slug: string; companiesHouseId: string | null }>>();

  for (const o of all) {
    const key = normalizeName(o.name);
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key)!.push({
      id: o.id,
      name: o.name,
      slug: o.slug,
      companiesHouseId: o.companiesHouseId,
    });
    if (o.companiesHouseId && o.companiesHouseId.trim()) {
      const chKey = o.companiesHouseId.trim().toLowerCase();
      if (!byChId.has(chKey)) byChId.set(chKey, []);
      byChId.get(chKey)!.push({
        id: o.id,
        name: o.name,
        slug: o.slug,
        companiesHouseId: o.companiesHouseId,
      });
    }
  }

  const seen = new Set<string>();
  const groups: VerificationReport["duplicateOrganisations"] = [];

  for (const g of byName.values()) {
    if (g.length > 1) {
      const key = g.map((x) => x.id).sort().join(",");
      if (!seen.has(key)) {
        seen.add(key);
        groups.push({
          ids: g.map((x) => x.id),
          names: g.map((x) => x.name),
          slugs: g.map((x) => x.slug),
          companiesHouseIds: g.map((x) => x.companiesHouseId),
        });
        if (groups.length >= limit) break;
      }
    }
  }

  for (const g of byChId.values()) {
    if (g.length > 1) {
      const key = g.map((x) => x.id).sort().join(",");
      if (!seen.has(key)) {
        seen.add(key);
        groups.push({
          ids: g.map((x) => x.id),
          names: g.map((x) => x.name),
          slugs: g.map((x) => x.slug),
          companiesHouseIds: g.map((x) => x.companiesHouseId),
        });
        if (groups.length >= limit) break;
      }
    }
  }

  return groups.slice(0, limit);
}

/** Records with same type, title, amount, source (exact duplicates). */
async function findDuplicateRecords(limit: number) {
  const dupKeys = await db
    .select({
      recordType: records.recordType,
      title: records.title,
      amount: records.amount,
      sourceId: records.sourceId,
      count: sql<number>`count(*)::int`.as("count"),
    })
    .from(records)
    .groupBy(records.recordType, records.title, records.amount, records.sourceId)
    .having(sql`count(*) > 1`)
    .orderBy(sql`count(*) desc`)
    .limit(limit);

  const result: VerificationReport["duplicateRecords"] = [];
  for (const k of dupKeys) {
    const whereClause =
      k.amount == null
        ? and(
            eq(records.recordType, k.recordType as any),
            eq(records.title, k.title),
            isNull(records.amount),
            eq(records.sourceId, k.sourceId),
          )
        : and(
            eq(records.recordType, k.recordType as any),
            eq(records.title, k.title),
            eq(records.amount, k.amount),
            eq(records.sourceId, k.sourceId),
          );
    const rows = await db.select({ id: records.id }).from(records).where(whereClause);
    result.push({
      recordType: String(k.recordType),
      title: k.title,
      amount: k.amount ? String(k.amount) : null,
      sourceId: Number(k.sourceId),
      count: rows.length,
      recordIds: rows.map((r) => r.id),
    });
  }
  return result;
}

/** Records with personId/organisationId/appgId pointing to non-existent entity. */
async function findOrphanRecords(limit: number) {
  const result: VerificationReport["orphanRecords"] = [];

  const withPerson = await db
    .select({ id: records.id, title: records.title, recordType: records.recordType, personId: records.personId })
    .from(records)
    .where(isNotNull(records.personId))
    .limit(500);

  const personIds = [...new Set(withPerson.map((r) => r.personId!).filter(Boolean))];
  const existingPeople = personIds.length
    ? await db.select({ id: people.id }).from(people).where(inArray(people.id, personIds))
    : [];
  const existingPersonSet = new Set(existingPeople.map((p) => p.id));

  for (const r of withPerson) {
    if (r.personId && !existingPersonSet.has(r.personId)) {
      result.push({ recordId: r.id, title: r.title, recordType: r.recordType, issue: "person", missingId: r.personId });
      if (result.length >= limit) return result;
    }
  }

  const withOrg = await db
    .select({ id: records.id, title: records.title, recordType: records.recordType, organisationId: records.organisationId })
    .from(records)
    .where(isNotNull(records.organisationId))
    .limit(500);

  const orgIds = [...new Set(withOrg.map((r) => r.organisationId!).filter(Boolean))];
  const existingOrgs = orgIds.length
    ? await db.select({ id: organisations.id }).from(organisations).where(inArray(organisations.id, orgIds))
    : [];
  const existingOrgSet = new Set(existingOrgs.map((o) => o.id));

  for (const r of withOrg) {
    if (r.organisationId && !existingOrgSet.has(r.organisationId)) {
      result.push({ recordId: r.id, title: r.title, recordType: r.recordType, issue: "organisation", missingId: r.organisationId });
      if (result.length >= limit) return result;
    }
  }

  const withAppg = await db
    .select({ id: records.id, title: records.title, recordType: records.recordType, appgId: records.appgId })
    .from(records)
    .where(isNotNull(records.appgId))
    .limit(500);

  const appgIds = [...new Set(withAppg.map((r) => r.appgId!).filter(Boolean))];
  const existingAppgs = appgIds.length
    ? await db.select({ id: appgs.id }).from(appgs).where(inArray(appgs.id, appgIds))
    : [];
  const existingAppgSet = new Set(existingAppgs.map((a) => a.id));

  for (const r of withAppg) {
    if (r.appgId && !existingAppgSet.has(r.appgId)) {
      result.push({ recordId: r.id, title: r.title, recordType: r.recordType, issue: "appg", missingId: r.appgId });
      if (result.length >= limit) return result;
    }
  }

  return result;
}

/** Merge duplicate person: keep keepId, move all references to it, delete mergeId. */
export async function mergePeople(keepId: number, mergeId: number): Promise<{ ok: boolean; error?: string }> {
  if (keepId === mergeId) return { ok: false, error: "Cannot merge self" };
  try {
    await db.transaction(async (tx) => {
      await tx.update(records).set({ personId: keepId }).where(eq(records.personId, mergeId));
      await tx.update(personLinkSuggestions).set({ personIdA: keepId }).where(eq(personLinkSuggestions.personIdA, mergeId));
      await tx.update(personLinkSuggestions).set({ personIdB: keepId }).where(eq(personLinkSuggestions.personIdB, mergeId));
      await tx.delete(people).where(eq(people.id, mergeId));
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Unknown error" };
  }
}

/** Merge duplicate organisation: keep keepId, move all references to it, delete mergeId. */
export async function mergeOrganisations(keepId: number, mergeId: number): Promise<{ ok: boolean; error?: string }> {
  if (keepId === mergeId) return { ok: false, error: "Cannot merge self" };
  try {
    await db.transaction(async (tx) => {
      await tx.update(records).set({ organisationId: keepId }).where(eq(records.organisationId, mergeId));
      await tx.update(chPersonMatches).set({ organisationId: keepId }).where(eq(chPersonMatches.organisationId, mergeId));
      await tx.delete(organisations).where(eq(organisations.id, mergeId));
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Unknown error" };
  }
}

/** Delete duplicate records, keeping keepId. */
export async function deleteDuplicateRecords(keepId: number, deleteIds: number[]): Promise<{ ok: boolean; deleted: number; error?: string }> {
  const toDelete = deleteIds.filter((id) => id !== keepId);
  if (toDelete.length === 0) return { ok: true, deleted: 0 };

  try {
    await db.transaction(async (tx) => {
      for (const recordId of toDelete) {
        await tx.delete(donationDetails).where(eq(donationDetails.recordId, recordId));
        await tx.delete(interestDetails).where(eq(interestDetails.recordId, recordId));
        await tx.delete(travelDetails).where(eq(travelDetails.recordId, recordId));
        await tx.delete(appgOfficerDetails).where(eq(appgOfficerDetails.recordId, recordId));
        await tx.delete(appgSupportDetails).where(eq(appgSupportDetails.recordId, recordId));
        await tx.delete(relationships).where(eq(relationships.recordId, recordId));
        await tx.delete(records).where(eq(records.id, recordId));
      }
    });
    return { ok: true, deleted: toDelete.length };
  } catch (e) {
    return { ok: false, deleted: 0, error: e instanceof Error ? e.message : "Unknown error" };
  }
}

/** Delete a single orphan record (record with missing person/org/appg reference). */
export async function deleteOrphanRecord(recordId: number): Promise<{ ok: boolean; error?: string }> {
  try {
    await db.transaction(async (tx) => {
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
