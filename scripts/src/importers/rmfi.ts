import {
  getOrCreateSource,
  findOrCreatePerson,
  findOrCreateOrganisation,
  fetchAndStoreRaw,
  upsertCanonicalRecord,
  insertInterestDetail,
  linkEntity,
  pool,
} from "../pipeline.js";
import {
  createIngestionRun,
  updateIngestionRunStatus,
  createIngestionRunItem,
} from "@workspace/db/queries";

const RMFI_URL =
  "https://www.parliament.uk/mps-lords-and-offices/standards-and-financial-interests/parliamentary-commissioner-for-standards/registers-of-interests/register-of-members-financial-interests/";

type InterestEntry = {
  mpName: string;
  category: string;
  description: string;
};

function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .trim();
}

function parseRMFIHtml(html: string): InterestEntry[] {
  const entries: InterestEntry[] = [];

  const mpSections = html.split(/<h[23][^>]*>/i);

  let currentMp = "";

  for (const section of mpSections) {
    const nameMatch = section.match(/^([^<]+)</);
    if (!nameMatch) continue;

    const candidateName = stripHtml(nameMatch[1]).trim();
    if (
      candidateName.length < 3 ||
      candidateName.length > 100 ||
      /^\d/.test(candidateName) ||
      /^(category|register|contents|house|published|introduction)/i.test(
        candidateName,
      )
    ) {
      continue;
    }

    if (/^[A-Z]/.test(candidateName) && candidateName.includes(",")) {
      const parts = candidateName.split(",").map((p) => p.trim());
      currentMp = parts.length >= 2 ? `${parts[1]} ${parts[0]}` : candidateName;
    } else if (/^[A-Z]/.test(candidateName)) {
      currentMp = candidateName;
    } else {
      continue;
    }

    const categoryBlocks = section.split(
      /(?:<strong>|<b>)\s*\d+\.\s*([^<]+)(?:<\/strong>|<\/b>)/i,
    );

    let currentCategory = "General";
    for (let i = 0; i < categoryBlocks.length; i++) {
      const block = categoryBlocks[i];

      if (i % 2 === 1) {
        currentCategory = stripHtml(block).trim();
        continue;
      }

      const items = block
        .split(/<li[^>]*>/i)
        .map((item) => stripHtml(item))
        .filter((item) => item.length > 10);

      for (const item of items) {
        if (
          /^(category|register|contents|nil|nothing)/i.test(item) ||
          item.length > 2000
        )
          continue;

        entries.push({
          mpName: currentMp,
          category: currentCategory,
          description: item.substring(0, 1000),
        });
      }
    }

    if (entries.filter((e) => e.mpName === currentMp).length === 0) {
      const plainItems = section
        .split(/<p[^>]*>/i)
        .map((p) => stripHtml(p))
        .filter(
          (p) =>
            p.length > 20 &&
            !/^(category|register|nil|nothing)/i.test(p) &&
            p !== currentMp,
        );

      for (const item of plainItems) {
        entries.push({
          mpName: currentMp,
          category: "General",
          description: item.substring(0, 1000),
        });
      }
    }
  }

  return entries;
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
    console.log(`Fetching: ${RMFI_URL}`);
    const response = await fetch(RMFI_URL, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; UK-Political-Influence-Tracker/1.0; civic transparency research)",
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-GB,en;q=0.5",
      },
    });

    if (!response.ok) {
      throw new Error(
        `Parliament.uk returned ${response.status}: ${response.statusText}`,
      );
    }

    const html = await response.text();
    console.log(`Fetched ${(html.length / 1024).toFixed(0)}KB of HTML`);

    const entries = parseRMFIHtml(html);
    console.log(
      `Parsed ${entries.length} interest entries from RMFI page`,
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
      url: RMFI_URL,
      excerpt: `Parsed ${entries.length} interest declarations from the RMFI.`,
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
          sourceId: source.id,
          rawSourceRowId: rawRowIds[i],
          personId: person.id,
        });

        if (record.isNew) {
          await insertInterestDetail({
            recordId: record.id,
            interestType: entry.category,
            description: entry.description,
          });
        }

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
