import { db } from "../index";
import { deleteRecordById } from "./records";
import { records } from "../schema/records";
import { people } from "../schema/people";
import { organisations } from "../schema/organisations";
import { appgs } from "../schema/appgs";
import { personLinkSuggestions } from "../schema/person-links";
import { chPersonMatches } from "../schema/companies-house";
import { entityDuplicateSuggestions } from "../schema/entity-duplicate-suggestions";
import { eq, and, sql, inArray, isNotNull, isNull } from "drizzle-orm";
import { getDismissedDuplicatePairKeySet } from "./duplicate-dismissals";

export type VerificationReport = {
  duplicatePeople: Array<{ ids: number[]; names: string[]; slugs: string[] }>;
  duplicateOrganisations: Array<{ ids: number[]; names: string[]; slugs: string[]; companiesHouseIds: (string | null)[] }>;
  duplicateRecords: Array<{
    recordType: string;
    title: string;
    amount: string | null;
    sourceId: number;
    /** Electoral Commission / register reference — rows with different refs are not duplicates. */
    ecRef: string | null;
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

/** Records with same type, title, amount, source, and ec_ref (exact duplicates). Different EC refs ⇒ not duplicates. */
async function findDuplicateRecords(limit: number) {
  const dismissed = await getDismissedDuplicatePairKeySet();

  const dupKeys = await db
    .select({
      recordType: records.recordType,
      title: records.title,
      amount: records.amount,
      sourceId: records.sourceId,
      ecRef: records.ecRef,
      count: sql<number>`count(*)::int`.as("count"),
    })
    .from(records)
    .groupBy(records.recordType, records.title, records.amount, records.sourceId, records.ecRef)
    .having(sql`count(*) > 1`)
    .orderBy(sql`count(*) desc`)
    .limit(limit);

  const result: VerificationReport["duplicateRecords"] = [];
  for (const k of dupKeys) {
    const base = and(
      eq(records.recordType, k.recordType as any),
      eq(records.title, k.title),
      eq(records.sourceId, k.sourceId),
      k.ecRef == null ? isNull(records.ecRef) : eq(records.ecRef, k.ecRef),
    );
    const whereClause =
      k.amount == null ? and(base, isNull(records.amount)) : and(base, eq(records.amount, k.amount));
    const rows = await db.select({ id: records.id }).from(records).where(whereClause);
    const recordIds = rows.map((r) => r.id);
    if (recordIds.length === 2) {
      const a = recordIds[0]!;
      const b = recordIds[1]!;
      const low = Math.min(a, b);
      const high = Math.max(a, b);
      if (dismissed.has(`${low}:${high}`)) {
        continue;
      }
    }
    result.push({
      recordType: String(k.recordType),
      title: k.title,
      amount: k.amount ? String(k.amount) : null,
      sourceId: Number(k.sourceId),
      ecRef: k.ecRef != null ? String(k.ecRef) : null,
      count: recordIds.length,
      recordIds,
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

/**
 * Move every reference from mergeId to keepId, then delete mergeId. Only ever called
 * from an explicit admin action — importers never merge.
 */
async function mergeEntity(
  entityType: "person" | "organisation",
  keepId: number,
  mergeId: number,
  reviewedBy?: string,
): Promise<{ ok: boolean; error?: string }> {
  if (keepId === mergeId) return { ok: false, error: "Cannot merge self" };
  try {
    await db.transaction(async (tx) => {
      const ex = (q: ReturnType<typeof sql>) => tx.execute(q);
      if (entityType === "person") {
        const [k] = await tx.select().from(people).where(eq(people.id, keepId));
        const [m] = await tx.select().from(people).where(eq(people.id, mergeId));
        if (!k || !m) throw new Error("Person not found");
        if (k.parliamentMemberId != null && m.parliamentMemberId != null && k.parliamentMemberId !== m.parliamentMemberId) {
          throw new Error("Both people have different Parliament ids — they are different people and cannot be merged");
        }
        await ex(sql`update records set person_id = ${keepId} where person_id = ${mergeId}`);
        await ex(sql`update council_memberships set person_id = ${keepId} where person_id = ${mergeId}`);
        await ex(sql`update committee_memberships set person_id = ${keepId} where person_id = ${mergeId}`);
        await ex(sql`update ch_person_matches set person_id = ${keepId} where person_id = ${mergeId}`);
        await ex(sql`update person_roles set person_id = ${keepId} where person_id = ${mergeId}`);
        await tx.update(personLinkSuggestions).set({ personIdA: keepId }).where(eq(personLinkSuggestions.personIdA, mergeId));
        await tx.update(personLinkSuggestions).set({ personIdB: keepId }).where(eq(personLinkSuggestions.personIdB, mergeId));
        if (k.parliamentMemberId == null && m.parliamentMemberId != null) {
          await tx.update(people).set({ parliamentMemberId: null }).where(eq(people.id, mergeId));
          await tx.update(people).set({ parliamentMemberId: m.parliamentMemberId, updatedAt: new Date() }).where(eq(people.id, keepId));
        }
      } else {
        const [k] = await tx.select().from(organisations).where(eq(organisations.id, keepId));
        const [m] = await tx.select().from(organisations).where(eq(organisations.id, mergeId));
        if (!k || !m) throw new Error("Organisation not found");
        if (k.companiesHouseId && m.companiesHouseId && k.companiesHouseId !== m.companiesHouseId) {
          throw new Error("Both organisations have different Companies House numbers — they cannot be merged");
        }
        await ex(sql`update records set organisation_id = ${keepId} where organisation_id = ${mergeId}`);
        await ex(sql`update ch_person_matches set organisation_id = ${keepId} where organisation_id = ${mergeId}`);
        await ex(sql`update government_contracts set organisation_id = ${keepId} where organisation_id = ${mergeId}`);
        await ex(sql`update planning_applications set organisation_id = ${keepId} where organisation_id = ${mergeId}`);
        if (!k.companiesHouseId && m.companiesHouseId) {
          await tx.update(organisations).set({ companiesHouseId: m.companiesHouseId, updatedAt: new Date() }).where(eq(organisations.id, keepId));
        }
      }
      const t = entityType;
      await ex(sql`update relationships set source_entity_id = ${keepId} where source_entity_type = ${t} and source_entity_id = ${mergeId}`);
      await ex(sql`update relationships set target_entity_id = ${keepId} where target_entity_type = ${t} and target_entity_id = ${mergeId}`);
      await ex(sql`update entity_links set from_entity_id = ${keepId} where from_entity_type = ${t} and from_entity_id = ${mergeId}`);
      await ex(sql`update entity_links set to_entity_id = ${keepId} where to_entity_type = ${t} and to_entity_id = ${mergeId}`);
      await ex(sql`update entity_identities set entity_id = ${keepId} where entity_type = ${t} and entity_id = ${mergeId}`);
      const low = Math.min(keepId, mergeId);
      const high = Math.max(keepId, mergeId);
      await tx
        .update(entityDuplicateSuggestions)
        .set({ reviewStatus: "accepted", reviewedBy: reviewedBy ?? "admin", reviewedAt: new Date() })
        .where(and(eq(entityDuplicateSuggestions.entityType, t), eq(entityDuplicateSuggestions.entityIdLow, low), eq(entityDuplicateSuggestions.entityIdHigh, high)));
      // Other open suggestions that mention the removed id are dropped; future imports re-flag if needed.
      await ex(sql`delete from entity_duplicate_suggestions where entity_type = ${t} and review_status = 'unreviewed' and (entity_id_low = ${mergeId} or entity_id_high = ${mergeId})`);
      if (entityType === "person") await tx.delete(people).where(eq(people.id, mergeId));
      else await tx.delete(organisations).where(eq(organisations.id, mergeId));
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Unknown error" };
  }
}

/** Merge duplicate person (admin action): keep keepId, move all references to it, delete mergeId. */
export async function mergePeople(keepId: number, mergeId: number, reviewedBy?: string): Promise<{ ok: boolean; error?: string }> {
  return mergeEntity("person", keepId, mergeId, reviewedBy);
}

/** Merge duplicate organisation (admin action): keep keepId, move all references to it, delete mergeId. */
export async function mergeOrganisations(keepId: number, mergeId: number, reviewedBy?: string): Promise<{ ok: boolean; error?: string }> {
  return mergeEntity("organisation", keepId, mergeId, reviewedBy);
}

export type DuplicateSuggestionRow = {
  id: number;
  entityType: "person" | "organisation" | "appg";
  reason: string;
  confidenceBand: string;
  createdAt: Date;
  a: { id: number; name: string; slug: string; detail: string | null; identifiers: string[]; recordCount: number };
  b: { id: number; name: string; slug: string; detail: string | null; identifiers: string[]; recordCount: number };
};

/** Open "possible duplicate" suggestions written by importers, for the admin review page. */
export async function listDuplicateSuggestions(opts: { entityType?: "person" | "organisation"; limit?: number; offset?: number } = {}): Promise<{ total: number; items: DuplicateSuggestionRow[] }> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const offset = Math.max(opts.offset ?? 0, 0);
  const where = and(
    eq(entityDuplicateSuggestions.reviewStatus, "unreviewed"),
    opts.entityType ? eq(entityDuplicateSuggestions.entityType, opts.entityType) : undefined,
  );
  const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(entityDuplicateSuggestions).where(where);
  const rows = await db.select().from(entityDuplicateSuggestions).where(where).orderBy(entityDuplicateSuggestions.id).limit(limit).offset(offset);

  async function describe(type: "person" | "organisation" | "appg", id: number) {
    const ids = await db.execute(sql`select identity_type, identity_value from entity_identities where entity_type = ${type} and entity_id = ${id} and identity_type not like 'name_in:%' and identity_type not like '%_slug'`);
    const identifiers = (ids.rows as Array<{ identity_type: string; identity_value: string }>).map((r) => `${r.identity_type}: ${r.identity_value}`);
    if (type === "person") {
      const [p] = await db.select().from(people).where(eq(people.id, id));
      const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(records).where(eq(records.personId, id));
      return { id, name: p?.name ?? "(deleted)", slug: p?.slug ?? "", detail: [p?.party, p?.chamber, p?.constituency].filter(Boolean).join(" · ") || null, identifiers, recordCount: n };
    }
    const [o] = await db.select().from(organisations).where(eq(organisations.id, id));
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(records).where(eq(records.organisationId, id));
    return { id, name: o?.name ?? "(deleted)", slug: o?.slug ?? "", detail: [o?.orgType, o?.companiesHouseId ? `CH ${o.companiesHouseId}` : null].filter(Boolean).join(" · ") || null, identifiers, recordCount: n };
  }

  const items: DuplicateSuggestionRow[] = [];
  for (const r of rows) {
    items.push({
      id: r.id,
      entityType: r.entityType,
      reason: r.reason,
      confidenceBand: r.confidenceBand,
      createdAt: r.createdAt,
      a: await describe(r.entityType, r.entityIdLow),
      b: await describe(r.entityType, r.entityIdHigh),
    });
  }
  return { total: count, items };
}

/** Admin confirms two entities are different — suggestion closed, nothing merged. */
export async function rejectDuplicateSuggestion(id: number, reviewedBy?: string): Promise<{ ok: boolean }> {
  const res = await db
    .update(entityDuplicateSuggestions)
    .set({ reviewStatus: "rejected", reviewedBy: reviewedBy ?? "admin", reviewedAt: new Date() })
    .where(eq(entityDuplicateSuggestions.id, id))
    .returning({ id: entityDuplicateSuggestions.id });
  return { ok: res.length > 0 };
}

/** Delete duplicate records, keeping keepId. */
export async function deleteDuplicateRecords(keepId: number, deleteIds: number[]): Promise<{ ok: boolean; deleted: number; error?: string }> {
  const toDelete = deleteIds.filter((id) => id !== keepId);
  if (toDelete.length === 0) return { ok: true, deleted: 0 };

  let deleted = 0;
  for (const recordId of toDelete) {
    const r = await deleteRecordById(recordId);
    if (!r.ok) return { ok: false, deleted, error: r.error };
    deleted += 1;
  }
  return { ok: true, deleted };
}

/** Delete a single orphan record (record with missing person/org/appg reference). */
export async function deleteOrphanRecord(recordId: number): Promise<{ ok: boolean; error?: string }> {
  return deleteRecordById(recordId);
}
