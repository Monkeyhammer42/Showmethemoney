import {
  getOrCreateSource,
  findOrCreatePerson,
  findOrCreateOrganisation,
  fetchAndStoreRaw,
  upsertCanonicalRecord,
  upsertInterestDetail,
  linkEntity,
  pool,
} from "../pipeline.js";
import {
  createIngestionRun,
  updateIngestionRunStatus,
  createIngestionRunItem,
} from "@workspace/db/queries";

const INTERESTS_API_BASE = "https://interests-api.parliament.uk/api/v1";
const INTERESTS_ENDPOINT = `${INTERESTS_API_BASE}/Interests`;

type InterestEntry = {
  mpName: string;
  category: string;
  description: string;
  registeredDate?: Date | null;
};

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
  } | null;
  registrationDate?: string | null;
  fields?: ApiField[] | null;
};

type InterestsSearchResponse = {
  items?: ApiInterest[];
  totalResults?: number;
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

function toInterestEntry(interest: ApiInterest): InterestEntry | null {
  const mpName =
    interest.member?.nameDisplayAs?.trim() ||
    interest.member?.nameListAs?.trim() ||
    "";
  const category = interest.category?.name?.trim() || "General";
  const summary = interest.summary?.trim() || "";
  const fieldText = flattenFieldText(interest.fields).join(" | ");
  const description = [summary, fieldText].filter(Boolean).join(" | ").trim();

  if (!mpName || !description) return null;

  const registeredDate =
    interest.registrationDate && typeof interest.registrationDate === "string"
      ? new Date(interest.registrationDate)
      : null;

  return {
    mpName: mpName.substring(0, 100),
    category: category.substring(0, 100),
    description: description.substring(0, 1000),
    registeredDate: registeredDate && !Number.isNaN(registeredDate.getTime()) ? registeredDate : null,
  };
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

    if (items.length < take) {
      break;
    }

    skip += items.length;
  }

  return all;
}

async function main() {
  console.log("Register of Members' Financial Interests Importer");
  console.log("==================================================");

  const run = await createIngestionRun({});
  await updateIngestionRunStatus(run.id, {
    status: "running",
    startedAt: new Date(),
  });

  try {
    console.log(`Fetching: ${INTERESTS_ENDPOINT}`);
    const interests = await fetchAllInterests();
    console.log(`Fetched ${interests.length} interests from API`);

    const entries = interests
      .map((interest) => toInterestEntry(interest))
      .filter((entry): entry is InterestEntry => entry !== null);
    console.log(
      `Parsed ${entries.length} interest entries from Register of Interests API`,
    );

    if (entries.length === 0) {
      console.log(
        "No entries parsed. The page structure may have changed.",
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
      name: "Register of Members' Financial Interests",
      sourceType: "register_of_interests",
      url: INTERESTS_ENDPOINT,
      excerpt: `Parsed ${entries.length} interest declarations from the Register of Interests API.`,
    });

    const rawRows = entries.map((entry, i) => ({
      rowIndex: i,
      rawData: JSON.stringify(entry),
    }));
    const { rawRowIds } = await fetchAndStoreRaw(source.id, rawRows);

    let created = 0;
    let updated = 0;
    let errored = 0;

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      try {
        const person = await findOrCreatePerson({
          name: entry.mpName,
          chamber: "House of Commons",
        });

        const title = `${entry.category}: ${entry.mpName}`;
        const record = await upsertCanonicalRecord({
          title: title.substring(0, 255),
          summary: entry.description,
          recordType: "interest",
          reviewStatus: "auto_ingested",
          directness: "direct",
          confidenceBand: "medium",
          date: entry.registeredDate ?? undefined,
          sourceId: source.id,
          rawSourceRowId: rawRowIds[i],
          personId: person.id,
        });

        await upsertInterestDetail({
          recordId: record.id,
          interestType: entry.category,
          description: entry.description,
          registeredDate: entry.registeredDate ?? undefined,
        });

        await linkEntity(record.id, { type: "person", id: person.id });

        await createIngestionRunItem({
          runId: run.id,
          rawRowId: rawRowIds[i],
          rowIndex: i,
          recordId: record.id,
          status: "completed",
        });

        if (record.isNew) created++;
        else updated++;

        if ((i + 1) % 50 === 0) {
          console.log(`  Processed ${i + 1}/${entries.length} entries...`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await createIngestionRunItem({
          runId: run.id,
          rawRowId: rawRowIds[i],
          rowIndex: i,
          status: "failed",
          errorMessage: msg,
        });
        errored++;
        console.error(`  Entry ${i} failed: ${msg}`);
      }
    }

    await updateIngestionRunStatus(run.id, {
      status: "completed",
      completedAt: new Date(),
      recordsCreated: created,
      recordsUpdated: updated,
      recordsErrored: errored,
    });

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
