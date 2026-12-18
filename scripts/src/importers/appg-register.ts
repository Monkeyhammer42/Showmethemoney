import {
  getOrCreateSource,
  findOrCreatePerson,
  findOrCreateOrganisation,
  findOrCreateAppg,
  fetchAndStoreRaw,
  upsertCanonicalRecord,
  insertAppgOfficerDetail,
  insertAppgSupportDetail,
  linkEntity,
  touchSourceSuccess,
  pool,
} from "../pipeline.js";
import { parseImportCli } from "../lib/import-cli.js";
import {
  appgDateIso,
  appgOfficerExternalId,
  appgSupportExternalId,
} from "../lib/appg-external-id.js";
import {
  createIngestionRun,
  updateIngestionRunStatus,
  createIngestionRunItem,
} from "@workspace/db/queries";

const INTERESTS_API_BASE = "https://interests-api.parliament.uk/api/v1";
const INTERESTS_ENDPOINT = `${INTERESTS_API_BASE}/Interests`;

type AppgEntry = {
  appgName: string;
  purpose?: string;
  category?: string;
  officers: Array<{ name: string; role: string; parliamentMemberId?: number | null }>;
  support: Array<{ provider: string; supportType: string; value?: string }>;
  date?: Date | null;
};

type ApiField = {
  value?: unknown;
  values?: ApiField[][] | null;
};

type ApiInterest = {
  summary?: string | null;
  category?: { name?: string | null } | null;
  member?: {
    id?: number | null;
    nameDisplayAs?: string | null;
    nameListAs?: string | null;
  } | null;
  registrationDate?: string | null;
  fields?: ApiField[] | null;
};

type InterestsSearchResponse = {
  items?: ApiInterest[];
};

function flattenFieldText(fields: ApiField[] | null | undefined): string[] {
  if (!fields || fields.length === 0) return [];
  const out: string[] = [];

  const walk = (field: ApiField): void => {
    if (typeof field.value === "string" && field.value.trim()) {
      out.push(field.value.trim());
    }
    if (field.values) {
      for (const group of field.values) {
        for (const child of group) walk(child);
      }
    }
  };

  for (const field of fields) walk(field);
  return out;
}

async function fetchAllInterests(): Promise<ApiInterest[]> {
  const all: ApiInterest[] = [];
  const take = 20; // API max
  let skip = 0;

  while (true) {
    const url = new URL(INTERESTS_ENDPOINT);
    url.searchParams.set("Skip", String(skip));
    url.searchParams.set("Take", String(take));
    url.searchParams.set("SortOrder", "PublishingDateDescending");
    url.searchParams.set("ExpandChildInterests", "true");

    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "UK-Political-Influence-Tracker/1.0 (civic transparency research)",
      },
    });
    if (!response.ok) {
      throw new Error(
        `Interests API returned ${response.status}: ${response.statusText}`,
      );
    }

    const payload = (await response.json()) as InterestsSearchResponse;
    const items = payload.items ?? [];
    all.push(...items);
    if (items.length < take) break;
    skip += items.length;
  }

  return all;
}

function parseAppgEntriesFromInterests(interests: ApiInterest[]): AppgEntry[] {
  const byName = new Map<string, AppgEntry>();
  const appgNameRegex =
    /\b(?:all-party parliamentary group|APPG)(?:\s+on)?\s+([A-Za-z0-9&,'()\/\- ]{3,120})/i;

  for (const interest of interests) {
    const memberName =
      interest.member?.nameDisplayAs?.trim() ||
      interest.member?.nameListAs?.trim() ||
      "";
    const category = interest.category?.name?.trim() || undefined;
    const lowerCategory = (category ?? "").toLowerCase();
    if (
      lowerCategory === "visits outside the uk" ||
      lowerCategory.includes("visit outside the uk") ||
      lowerCategory.includes("hospitality") ||
      lowerCategory.includes("gifts, benefits")
    ) {
      continue;
    }
    const fullTextParts = [
      interest.summary?.trim() || "",
      ...flattenFieldText(interest.fields),
    ].filter(Boolean);
    const text = fullTextParts.join(" | ");
    const lowerText = text.toLowerCase();
    if (lowerText.includes("international visit to")) {
      continue;
    }

    const appgMatch = text.match(appgNameRegex);
    if (!appgMatch) {
      continue;
    }

    const appgName = appgMatch[1]
      .replace(/[.;:|].*$/, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!appgName) continue;

    // Reject boilerplate phrases that the regex wrongly captures when the real APPG name is missing
    const lowerName = appgName.toLowerCase();
    if (
      /^of which i am (an? )?(officer|member|chair|secretary|treasurer)/.test(lowerName) ||
      /^of which (i am|they are)/.test(lowerName) ||
      /^of whom i am/.test(lowerName)
    ) {
      continue;
    }
    if (
      lowerName === "visits outside the uk" ||
      lowerName === "gifts, benefits and hospitality from uk sources" ||
      lowerName === "gifts, benefits and hospitality from non-uk sources"
    ) {
      continue;
    }

    const registrationDate =
      interest.registrationDate && typeof interest.registrationDate === "string"
        ? new Date(interest.registrationDate)
        : null;
    const validRegistrationDate =
      registrationDate && !Number.isNaN(registrationDate.getTime())
        ? registrationDate
        : null;

    const existing = byName.get(appgName) ?? {
      appgName,
      purpose: text.substring(0, 500),
      category,
      officers: [],
      support: [],
      date: validRegistrationDate,
    };

    const lower = text.toLowerCase();
    let role = "";
    if (lower.includes("vice-chair")) role = "Vice-Chair";
    else if (lower.includes("co-chair") || lower.includes("chair")) role = "Chair";
    else if (lower.includes("secretary")) role = "Secretary";
    else if (lower.includes("treasurer")) role = "Treasurer";
    else if (lower.includes("officer")) role = "Officer";

    if (role && memberName) {
      existing.officers.push({
        name: memberName.substring(0, 100),
        role,
        parliamentMemberId: interest.member?.id ?? null,
      });
    }

    if (
      /\b(secretariat|support for appg|donation to appg|funded by .*appg|provided by .*appg|sponsored by .*appg)\b/i.test(
        text,
      )
    ) {
      existing.support.push({
        provider: text.substring(0, 200),
        supportType: "Declared support",
      });
    }

    // Prefer the latest registration date among any matched interests.
    if (validRegistrationDate) {
      if (!existing.date || validRegistrationDate > existing.date) {
        existing.date = validRegistrationDate;
      }
    }

    byName.set(appgName, existing);
  }

  return [...byName.values()].filter(
    (entry) => entry.officers.length > 0 || entry.support.length > 0 || !!entry.purpose,
  );
}

async function main() {
  console.log("APPG Register Importer");
  console.log("======================");

  const { dryRun } = parseImportCli(process.argv);
  if (dryRun) {
    console.log("Dry run: no database writes. Would parse APPG entries and upsert records.");
    process.exit(0);
  }

  const run = await createIngestionRun({});
  await updateIngestionRunStatus(run.id, {
    status: "running",
    startedAt: new Date(),
  });

  try {
    console.log(`Fetching: ${INTERESTS_ENDPOINT}`);
    const interests = await fetchAllInterests();
    console.log(`Fetched ${interests.length} interests from API`);

    const appgEntries = parseAppgEntriesFromInterests(interests);
    console.log(
      `Parsed ${appgEntries.length} APPG-linked entries from Register of Interests API`,
    );

    if (appgEntries.length === 0) {
      console.log(
        "No APPG entries parsed. The page structure may have changed.",
      );
      await updateIngestionRunStatus(run.id, {
        status: "completed",
        completedAt: new Date(),
        recordsCreated: 0,
      });
      await pool.end();
      return;
    }

    const source = await getOrCreateSource({
      name: "Register of All-Party Parliamentary Groups",
      sourceType: "appg_register",
      url: INTERESTS_ENDPOINT,
      excerpt: `Parsed ${appgEntries.length} APPG-linked entries from the Register of Interests API.`,
    });

    let totalRawIndex = 0;
    let created = 0;
    let updated = 0;
    let errored = 0;

    for (const appgEntry of appgEntries) {
      try {
        const appg = await findOrCreateAppg({
          name: appgEntry.appgName,
          purpose: appgEntry.purpose,
          category: appgEntry.category,
        });

        for (const officer of appgEntry.officers) {
          const rawRow = {
            rowIndex: totalRawIndex++,
            rawData: JSON.stringify({
              appg: appgEntry.appgName,
              type: "officer",
              ...officer,
            }),
          };
          const { rawRowIds } = await fetchAndStoreRaw(source.id, [rawRow]);

          try {
            const person = await findOrCreatePerson({
              name: officer.name,
              chamber: "House of Commons",
              ids: officer.parliamentMemberId != null ? [{ type: "parliament_member_id", value: String(officer.parliamentMemberId) }] : [],
              nameScope: "appg:officer",
              sourceId: source.id,
            });

            const title = `${officer.role} of ${appgEntry.appgName}`;
            const dateIso = appgDateIso(appgEntry.date ?? null);
            const record = await upsertCanonicalRecord({
              title,
              summary: `${officer.name} serves as ${officer.role} of the All-Party Parliamentary Group on ${appgEntry.appgName}.`,
              recordType: "appg_officer",
              reviewStatus: "auto_ingested",
              directness: "direct",
              confidenceBand: "medium",
              date: appgEntry.date ?? undefined,
              sourceId: source.id,
              rawSourceRowId: rawRowIds[0],
              externalIdType: "appg_entry_v1",
              externalId: appgOfficerExternalId(
                appgEntry.appgName,
                officer.name,
                officer.role,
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
                role: officer.role,
                appointedDate: appgEntry.date ?? undefined,
              });
            }

            await linkEntity(record.id, { type: "person", id: person.id });
            await linkEntity(record.id, { type: "appg", id: appg.id });

            await createIngestionRunItem({
              runId: run.id,
              rawRowId: rawRowIds[0],
              rowIndex: rawRow.rowIndex,
              recordId: record.id,
              status: "completed",
            });

            if (record.isNew) created++;
            else updated++;
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            await createIngestionRunItem({
              runId: run.id,
              rawRowId: rawRowIds[0],
              rowIndex: rawRow.rowIndex,
              status: "failed",
              errorMessage: msg,
            });
            errored++;
            console.error(
              `  Officer "${officer.name}" for ${appgEntry.appgName} failed: ${msg}`,
            );
          }
        }

        for (const support of appgEntry.support) {
          const rawRow = {
            rowIndex: totalRawIndex++,
            rawData: JSON.stringify({
              appg: appgEntry.appgName,
              type: "support",
              ...support,
            }),
          };
          const { rawRowIds } = await fetchAndStoreRaw(source.id, [rawRow]);

          try {
            const title = `Financial support for ${appgEntry.appgName}`;
            const dateIso = appgDateIso(appgEntry.date ?? null);
            const record = await upsertCanonicalRecord({
              title,
              summary: `${support.provider} provided ${support.supportType.toLowerCase()} support${support.value ? ` valued at £${support.value}` : ""} to the APPG on ${appgEntry.appgName}.`,
              recordType: "appg_support",
              amount: support.value,
              reviewStatus: "auto_ingested",
              directness: "direct",
              confidenceBand: "medium",
              date: appgEntry.date ?? undefined,
              sourceId: source.id,
              rawSourceRowId: rawRowIds[0],
              externalIdType: "appg_entry_v1",
              externalId: appgSupportExternalId(
                appgEntry.appgName,
                support.provider,
                support.supportType,
                support.value,
                dateIso,
              ),
              parseVersion: "appg_v1",
              parseConfidence: 0.65,
              appgId: appg.id,
            });

            if (record.isNew) {
              await insertAppgSupportDetail({
                recordId: record.id,
                supportType: support.supportType,
                value: support.value,
                provider: support.provider,
              });
            }

            await linkEntity(record.id, { type: "appg", id: appg.id });

            const org = await findOrCreateOrganisation({
              name: support.provider.substring(0, 100),
              nameScope: "appg:provider",
              sourceId: source.id,
            });
            await linkEntity(record.id, {
              type: "organisation",
              id: org.id,
            });

            await createIngestionRunItem({
              runId: run.id,
              rawRowId: rawRowIds[0],
              rowIndex: rawRow.rowIndex,
              recordId: record.id,
              status: "completed",
            });

            if (record.isNew) created++;
            else updated++;
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            await createIngestionRunItem({
              runId: run.id,
              rawRowId: rawRowIds[0],
              rowIndex: rawRow.rowIndex,
              status: "failed",
              errorMessage: msg,
            });
            errored++;
            console.error(
              `  Support for ${appgEntry.appgName} failed: ${msg}`,
            );
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errored++;
        console.error(`  APPG "${appgEntry.appgName}" failed: ${msg}`);
      }
    }

    await updateIngestionRunStatus(run.id, {
      status: "completed",
      completedAt: new Date(),
      recordsCreated: created,
      recordsUpdated: updated,
      recordsErrored: errored,
    });

    await touchSourceSuccess(source.id);

    console.log(
      `\nDone! Created: ${created}, Updated: ${updated}, Errored: ${errored}`,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`Import failed: ${msg}`);
    await updateIngestionRunStatus(run.id, {
      status: "failed",
      completedAt: new Date(),
      errorMessage: msg,
    });
  }

  await pool.end();
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
