import { db, organisations, sourceRecordsRaw, sources } from "@workspace/db";
import { desc, eq } from "drizzle-orm";
import { createIngestionRun, createIngestionRunItem, updateIngestionRunStatus } from "@workspace/db/queries";
import {
  findOrCreateAppg,
  findOrCreateOrganisation,
  findOrCreatePerson,
  insertAppgOfficerDetail,
  insertAppgSupportDetail,
  linkEntity,
  pool,
  upsertCanonicalRecord,
} from "./pipeline.js";
import { appgDateIso, appgOfficerExternalId, appgSupportExternalId } from "./lib/appg-external-id.js";

type ApiField = {
  name?: string | null;
  value?: unknown;
  values?: ApiField[][] | null;
};

type ApiInterest = {
  summary?: string | null;
  category?: { name?: string | null } | null;
  member?: {
    nameDisplayAs?: string | null;
    nameListAs?: string | null;
    house?: string | null;
  } | null;
  registrationDate?: string | null;
  fields?: ApiField[] | null;
};

const APPG_NAME_REGEX =
  /\b(?:all-party parliamentary group|APPG)(?:\s+on)?\s+([A-Za-z0-9&,'()\/\- ]{3,120})/i;

function flattenFieldText(fields: ApiField[] | null | undefined): string[] {
  if (!fields || fields.length === 0) return [];
  const out: string[] = [];
  const walk = (field: ApiField): void => {
    if (typeof field.value === "string" && field.value.trim()) out.push(field.value.trim());
    if (field.values) for (const group of field.values) for (const child of group) walk(child);
  };
  for (const field of fields) walk(field);
  return out;
}

function getFieldValues(
  fields: ApiField[] | null | undefined,
  fieldName: string,
): Record<string, unknown>[] {
  if (!fields) return [];
  const field = fields.find((f) => (f.name ?? "").toLowerCase() === fieldName.toLowerCase());
  if (!field?.values || !Array.isArray(field.values)) return [];

  const out: Record<string, unknown>[] = [];
  for (const group of field.values) {
    if (!Array.isArray(group)) continue;
    const obj: Record<string, unknown> = {};
    for (const item of group) {
      if (item?.name && item.value != null) obj[item.name] = item.value;
    }
    if (Object.keys(obj).length > 0) out.push(obj);
  }
  return out;
}

function parseAppgName(text: string): string | null {
  const m = text.match(APPG_NAME_REGEX);
  if (!m?.[1]) return null;
  const appgName = m[1].replace(/[.;:|].*$/, "").replace(/\s+/g, " ").trim();
  if (!appgName) return null;
  const lower = appgName.toLowerCase();
  if (
    /^of which i am (an? )?(officer|member|chair|secretary|treasurer)/.test(lower) ||
    /^of which (i am|they are)/.test(lower) ||
    /^of whom i am/.test(lower)
  ) {
    return null;
  }
  // Guard against category-like artefacts that are not APPG names.
  if (
    lower === "visits outside the uk" ||
    lower === "gifts, benefits and hospitality from uk sources" ||
    lower === "gifts, benefits and hospitality from non-uk sources"
  ) {
    return null;
  }
  return appgName;
}

function parseRole(text: string): string | null {
  const lower = text.toLowerCase();
  if (lower.includes("vice-chair")) return "Vice-Chair";
  if (lower.includes("co-chair") || lower.includes("chair")) return "Chair";
  if (lower.includes("secretary")) return "Secretary";
  if (lower.includes("treasurer")) return "Treasurer";
  if (lower.includes("officer")) return "Officer";
  return null;
}

function isTravelCategory(category?: string | null): boolean {
  const c = (category ?? "").trim().toLowerCase();
  return (
    c === "visits outside the uk" ||
    c.includes("visit outside the uk") ||
    c.includes("hospitality") ||
    c.includes("gifts, benefits")
  );
}

function parseDate(v?: string | null): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

function extractSupportProvider(text: string): string | null {
  const patterns = [
    /(?:sponsored by)\s+([^);.|]{3,180})/i,
    /(?:provided by|funded by|supported by|donated by|secretariat (?:is|provided by))\s+([^.;|]{3,180})/i,
    /(?:support from|donation from)\s+([^.;|]{3,180})/i,
    /(?:estimated amount of support[^\w]*)\s*([^.;|]{3,180})/i,
    /(?:name of donor[^\w]*)\s*([^.;|]{3,180})/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) return match[1].trim();
  }
  return null;
}

function extractProviderFromStructuredFields(fields: ApiField[] | null | undefined): string | null {
  const donorGroups = getFieldValues(fields, "Donors");
  for (const donor of donorGroups) {
    const candidate =
      donor.Name ??
      donor.DonorName ??
      donor.Provider ??
      donor.Organisation ??
      donor.OrganisationName ??
      null;
    if (candidate) {
      const value = String(candidate).trim();
      if (value.length >= 3) return value;
    }
  }
  return null;
}

function normalizeProviderName(raw: string): string {
  let normalized = raw
    .replace(/\s+/g, " ")
    .replace(/^[\s\-:;,.]+|[\s\-:;,.]+$/g, "")
    .replace(/\s*-\s*£[\d,]+(?:\.\d+)?\s*$/i, "")
    .replace(/\((?:[^)]*secretariat[^)]*|[^)]*sponsored by[^)]*)\)/gi, "")
    .replace(/\bsecretariat\b.*$/i, "")
    .replace(/\b(the|a)\s+/gi, "")
    .trim();

  if (normalized.includes(",")) {
    normalized = normalized.split(",")[0]?.trim() ?? normalized;
  }

  normalized = normalized.replace(/\s+/g, " ").trim();
  return normalized;
}

function isLikelyAppgName(value: string): boolean {
  const lower = value.toLowerCase();
  return (
    lower.includes("all-party parliamentary group") ||
    lower.startsWith("appg ") ||
    lower.startsWith("appg for ") ||
    lower.startsWith("uk all-party parliamentary group")
  );
}

function canonicalOrganisationKey(raw: string): string {
  const base = raw
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[.,/#!$%^*;:{}=_`~()"'?<>[\]\\|+-]/g, " ")
    .replace(/\b(the|and|of|for)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!base) return "";

  const withoutSuffix = base
    .replace(
      /\b(limited|ltd|plc|llp|inc|corp|corporation|co|company|cic|foundation|charity)\b/g,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();

  return withoutSuffix || base;
}

function buildProviderFallback(text: string): string {
  const compact = text.replace(/\s+/g, " ").trim();
  const firstChunk = compact.split("|").map((s) => s.trim()).find(Boolean) ?? compact;
  return firstChunk.length > 80 ? `${firstChunk.slice(0, 77)}...` : firstChunk;
}

function parseInterest(interest: ApiInterest) {
  const memberName =
    interest.member?.nameDisplayAs?.trim() || interest.member?.nameListAs?.trim() || "";
  const category = interest.category?.name?.trim() || undefined;
  if (isTravelCategory(category)) return null;
  const text = [interest.summary?.trim() || "", ...flattenFieldText(interest.fields)]
    .filter(Boolean)
    .join(" | ");
  const appgName = parseAppgName(text);
  if (!appgName) return null;
  const lowerText = text.toLowerCase();
  if (lowerText.includes("international visit to")) return null;

  const provider = normalizeProviderName(
    extractProviderFromStructuredFields(interest.fields) ??
      extractSupportProvider(text) ??
      buildProviderFallback(text),
  );

  return {
    appgName,
    memberName,
    category,
    purpose: text.substring(0, 500),
    role: parseRole(text),
    hasSupport:
      /\b(secretariat|support for appg|donation to appg|funded by .*appg|provided by .*appg|sponsored by .*appg)\b/i.test(
        text,
      ),
    registrationDate: parseDate(interest.registrationDate),
    supportProviderText: provider && !isLikelyAppgName(provider) ? provider : null,
  };
}

async function getLatestRmfiSourceId(): Promise<number | null> {
  const withRawRows = await db
    .select({ sourceId: sourceRecordsRaw.sourceId })
    .from(sourceRecordsRaw)
    .innerJoin(sources, eq(sources.id, sourceRecordsRaw.sourceId))
    .where(eq(sources.sourceType, "register_of_interests"))
    .orderBy(desc(sourceRecordsRaw.id))
    .limit(1);
  if (withRawRows[0]?.sourceId) return withRawRows[0].sourceId;

  const rows = await db
    .select({ id: sources.id })
    .from(sources)
    .where(eq(sources.sourceType, "register_of_interests"))
    .orderBy(desc(sources.updatedAt))
    .limit(1);
  return rows[0]?.id ?? null;
}

function looksLikeRmfiRaw(rawData: string | null): boolean {
  if (!rawData) return false;
  try {
    const parsed = JSON.parse(rawData) as Record<string, unknown>;
    return (
      typeof parsed === "object" &&
      parsed !== null &&
      ("member" in parsed || "category" in parsed) &&
      ("summary" in parsed || "fields" in parsed)
    );
  } catch {
    return false;
  }
}

async function findFallbackRmfiSourceIdByRawShape(): Promise<number | null> {
  const recentRaw = await db
    .select({
      sourceId: sourceRecordsRaw.sourceId,
      rawData: sourceRecordsRaw.rawData,
    })
    .from(sourceRecordsRaw)
    .orderBy(desc(sourceRecordsRaw.id))
    .limit(5000);

  for (const row of recentRaw) {
    if (looksLikeRmfiRaw(row.rawData)) return row.sourceId;
  }
  return null;
}

async function buildOrganisationAliasIndex(): Promise<Map<string, number>> {
  const rows = await db
    .select({ id: organisations.id, name: organisations.name })
    .from(organisations);

  const index = new Map<string, number>();
  for (const row of rows) {
    const key = canonicalOrganisationKey(normalizeProviderName(row.name));
    if (key && !index.has(key)) index.set(key, row.id);
  }
  return index;
}

async function main() {
  const dryRun = ["1", "true", "yes"].includes(
    (process.env.REPROCESS_DRY_RUN ?? "").toLowerCase(),
  );
  let sourceId = process.env.REPROCESS_SOURCE_ID
    ? Number(process.env.REPROCESS_SOURCE_ID)
    : await getLatestRmfiSourceId();
  if (!sourceId || !Number.isFinite(sourceId)) {
    throw new Error("No register_of_interests source found. Run import:rmfi first.");
  }

  const run = dryRun ? null : await createIngestionRun({ sourceId });
  if (run) {
    await updateIngestionRunStatus(run.id, { status: "running", startedAt: new Date() });
  }

  const batchSize = Number(process.env.REPROCESS_BATCH_SIZE ?? 1000);
  let offset = 0;
  let created = 0;
  let updated = 0;
  let errored = 0;
  let processed = 0;
  const providerOrgIdByKey = new Map<string, number>();
  const organisationAliasIndex = await buildOrganisationAliasIndex();
  let dryOfficerCandidates = 0;
  let drySupportCandidates = 0;
  let dryProviderMatchedExisting = 0;
  let dryProviderWouldCreate = 0;
  const dryNewProviderKeys = new Set<string>();
  const drySamples: string[] = [];

  console.log("Reprocess APPG links from RMFI raw rows");
  console.log("=======================================");
  console.log(`sourceId=${sourceId} batchSize=${batchSize} dryRun=${dryRun ? "on" : "off"}`);

  try {
    const sourceRawCountRows = await db
      .select({ count: sourceRecordsRaw.id })
      .from(sourceRecordsRaw)
      .where(eq(sourceRecordsRaw.sourceId, sourceId))
      .limit(1);
    if (sourceRawCountRows.length === 0 && !process.env.REPROCESS_SOURCE_ID) {
      const fallbackSourceId = await findFallbackRmfiSourceIdByRawShape();
      if (fallbackSourceId && fallbackSourceId !== sourceId) {
        sourceId = fallbackSourceId;
        console.log(`No raw rows for initial source. Auto-switched to RMFI-like sourceId=${sourceId}.`);
      } else {
        throw new Error(
          "No RMFI raw rows found. Set REPROCESS_SOURCE_ID to a source id that has stored RMFI raw rows.",
        );
      }
    }

    while (true) {
      const rawRows = await db
        .select({
          id: sourceRecordsRaw.id,
          rowIndex: sourceRecordsRaw.rowIndex,
          rawData: sourceRecordsRaw.rawData,
        })
        .from(sourceRecordsRaw)
        .where(eq(sourceRecordsRaw.sourceId, sourceId))
        .orderBy(sourceRecordsRaw.id)
        .limit(batchSize)
        .offset(offset);
      if (rawRows.length === 0) break;

      for (const row of rawRows) {
        try {
          if (!row.rawData) continue;
          const interest = JSON.parse(row.rawData) as ApiInterest;
          const parsed = parseInterest(interest);
          if (!parsed) continue;

          if (dryRun) {
            let rowProducedRecord = false;
            if (parsed.role && parsed.memberName) {
              dryOfficerCandidates++;
              rowProducedRecord = true;
            }
            if (parsed.hasSupport) {
              if (!parsed.supportProviderText) continue;
              drySupportCandidates++;
              const providerName = parsed.supportProviderText;
              const providerKey = canonicalOrganisationKey(providerName);
              if (providerKey) {
                const inRun = providerOrgIdByKey.get(providerKey);
                const existingId = inRun && inRun > 0 ? inRun : organisationAliasIndex.get(providerKey) ?? null;
                if (existingId && existingId > 0) {
                  dryProviderMatchedExisting++;
                  if (drySamples.length < 20) {
                    drySamples.push(`[match] ${providerName} -> org#${existingId}`);
                  }
                } else if (!dryNewProviderKeys.has(providerKey)) {
                  dryNewProviderKeys.add(providerKey);
                  dryProviderWouldCreate++;
                  if (drySamples.length < 20) {
                    drySamples.push(`[create] ${providerName}`);
                  }
                }
                if (existingId && existingId > 0) {
                  providerOrgIdByKey.set(providerKey, existingId);
                }
              }
              rowProducedRecord = true;
            }
            if (rowProducedRecord) processed++;
            continue;
          }

          const appg = await findOrCreateAppg({
            name: parsed.appgName,
            purpose: parsed.purpose,
            category: parsed.category,
          });

          let rowProducedRecord = false;

          if (parsed.role && parsed.memberName) {
            const person = await findOrCreatePerson({
              name: parsed.memberName,
              chamber: interest.member?.house === "Lords" ? "House of Lords" : "House of Commons",
            });
            const dateIso = appgDateIso(parsed.registrationDate ?? null);
            const record = await upsertCanonicalRecord({
              title: `${parsed.role} of ${parsed.appgName}`,
              summary: `${parsed.memberName} serves as ${parsed.role} of the All-Party Parliamentary Group on ${parsed.appgName}.`,
              recordType: "appg_officer",
              reviewStatus: "auto_ingested",
              directness: "direct",
              confidenceBand: "medium",
              date: parsed.registrationDate ?? undefined,
              sourceId,
              rawSourceRowId: row.id,
              externalIdType: "appg_entry_v1",
              externalId: appgOfficerExternalId(
                parsed.appgName,
                parsed.memberName,
                parsed.role,
                dateIso,
              ),
              parseVersion: "appg_v1",
              parseConfidence: 0.65,
              personId: person.id,
              appgId: appg.id,
            });
            if (record.isNew) {
              await insertAppgOfficerDetail({
                recordId: record.id,
                role: parsed.role,
                appointedDate: parsed.registrationDate ?? undefined,
              });
            }
            await linkEntity(record.id, { type: "person", id: person.id });
            await linkEntity(record.id, { type: "appg", id: appg.id });
            if (record.isNew) created++;
            else updated++;
            rowProducedRecord = true;
          }

          if (parsed.hasSupport) {
            if (!parsed.supportProviderText) continue;
            const providerName = parsed.supportProviderText;
            const providerKey = canonicalOrganisationKey(providerName);
            if (!providerKey) continue;
            let orgId = providerOrgIdByKey.get(providerKey) ?? null;
            if (!orgId) {
              const existingId = organisationAliasIndex.get(providerKey) ?? null;
              if (existingId) {
                orgId = existingId;
              } else {
                const org = await findOrCreateOrganisation({
                  name: providerName,
                  orgType: "Other",
                });
                orgId = org.id;
                organisationAliasIndex.set(providerKey, org.id);
              }
              providerOrgIdByKey.set(providerKey, orgId);
            }
            const dateIso = appgDateIso(parsed.registrationDate ?? null);
            const record = await upsertCanonicalRecord({
              title: `Support for APPG on ${parsed.appgName}`,
              summary: `Declared support for APPG on ${parsed.appgName}: ${providerName}`,
              recordType: "appg_support",
              reviewStatus: "auto_ingested",
              directness: "direct",
              confidenceBand: "low",
              date: parsed.registrationDate ?? undefined,
              sourceId,
              rawSourceRowId: row.id,
              externalIdType: "appg_entry_v1",
              externalId: appgSupportExternalId(
                parsed.appgName,
                providerName,
                "Declared support",
                undefined,
                dateIso,
              ),
              parseVersion: "appg_v1",
              parseConfidence: 0.65,
              organisationId: orgId,
              appgId: appg.id,
            });
            if (record.isNew) {
              await insertAppgSupportDetail({
                recordId: record.id,
                supportType: "Declared support",
                provider: providerName,
                value: undefined,
              });
            }
            await linkEntity(record.id, { type: "organisation", id: orgId });
            await linkEntity(record.id, { type: "appg", id: appg.id });
            if (record.isNew) created++;
            else updated++;
            rowProducedRecord = true;
          }

          if (rowProducedRecord) {
            processed++;
            await createIngestionRunItem({
              runId: run!.id,
              rawRowId: row.id,
              rowIndex: row.rowIndex ?? null,
              status: "completed",
            });
          }
        } catch (err) {
          errored++;
          if (run) {
            await createIngestionRunItem({
              runId: run.id,
              rawRowId: row.id,
              rowIndex: row.rowIndex ?? null,
              status: "failed",
              errorMessage: err instanceof Error ? err.message : String(err),
            });
          }
        }
      }

      offset += rawRows.length;
      console.log(`[reprocess:appg] processed=${processed} created=${created} updated=${updated} errored=${errored}`);
    }

    if (run) {
      await updateIngestionRunStatus(run.id, {
        status: "completed",
        completedAt: new Date(),
        recordsCreated: created,
        recordsUpdated: updated,
        recordsErrored: errored,
      });
      console.log(`Done. processed=${processed} created=${created} updated=${updated} errored=${errored}`);
    } else {
      console.log("Dry run complete.");
      console.log(
        `processed=${processed} officerCandidates=${dryOfficerCandidates} supportCandidates=${drySupportCandidates} providerMatchedExisting=${dryProviderMatchedExisting} providerWouldCreate=${dryProviderWouldCreate}`,
      );
      if (drySamples.length > 0) {
        console.log("Sample provider mappings:");
        for (const sample of drySamples) console.log(`  ${sample}`);
      }
    }
  } catch (err) {
    if (run) {
      await updateIngestionRunStatus(run.id, {
        status: "failed",
        completedAt: new Date(),
        recordsCreated: created,
        recordsUpdated: updated,
        recordsErrored: errored,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
    throw err;
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("APPG reprocess failed:", err);
  process.exit(1);
});

