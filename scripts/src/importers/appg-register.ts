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
  pool,
} from "../pipeline.js";
import {
  createIngestionRun,
  updateIngestionRunStatus,
  createIngestionRunItem,
} from "@workspace/db/queries";

const APPG_URL =
  "https://www.parliament.uk/mps-lords-and-offices/standards-and-financial-interests/parliamentary-commissioner-for-standards/registers-of-interests/register-of-all-party-parliamentary-groups/";

type AppgEntry = {
  appgName: string;
  purpose?: string;
  category?: string;
  officers: Array<{ name: string; role: string }>;
  support: Array<{ provider: string; supportType: string; value?: string }>;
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

function parseAppgHtml(html: string): AppgEntry[] {
  const entries: AppgEntry[] = [];

  const appgBlocks = html.split(/<h[23][^>]*>/i);

  for (const block of appgBlocks) {
    const nameMatch = block.match(/^([^<]+)/);
    if (!nameMatch) continue;

    const rawName = stripHtml(nameMatch[1]).trim();

    if (
      rawName.length < 5 ||
      rawName.length > 200 ||
      /^\d/.test(rawName) ||
      /^(register|contents|house|published|introduction|category|all-party|guidance)/i.test(rawName)
    ) {
      continue;
    }

    const entry: AppgEntry = {
      appgName: rawName,
      officers: [],
      support: [],
    };

    const purposeMatch = block.match(
      /(?:purpose|object(?:ive)?s?)\s*[:.]?\s*(?:<[^>]*>)*\s*([^<]+)/i,
    );
    if (purposeMatch) {
      entry.purpose = stripHtml(purposeMatch[1]).substring(0, 500);
    }

    const categoryMatch = block.match(
      /(?:category|subject)\s*[:.]?\s*(?:<[^>]*>)*\s*([^<]+)/i,
    );
    if (categoryMatch) {
      entry.category = stripHtml(categoryMatch[1]).substring(0, 100);
    }

    const officerPatterns = [
      /(?:chair(?:man|person|woman)?|co-chair)\s*[:.]?\s*(?:<[^>]*>)*\s*([^<\n]+)/gi,
      /(?:vice[- ]chair)\s*[:.]?\s*(?:<[^>]*>)*\s*([^<\n]+)/gi,
      /(?:officer|secretary|treasurer)\s*[:.]?\s*(?:<[^>]*>)*\s*([^<\n]+)/gi,
    ];
    const roleLabels = ["Chair", "Vice-Chair", "Officer"];

    for (let p = 0; p < officerPatterns.length; p++) {
      let match;
      while ((match = officerPatterns[p].exec(block)) !== null) {
        const name = stripHtml(match[1]).trim();
        if (name.length > 3 && name.length < 100 && /^[A-Z]/.test(name)) {
          entry.officers.push({ name, role: roleLabels[p] });
        }
      }
    }

    const supportMatch = block.match(
      /(?:financial|material|monetary)\s+(?:benefit|support|assistance)[^<]*(?:<[^>]*>)*([^]*?)(?=<h[23]|$)/i,
    );
    if (supportMatch) {
      const supportText = supportMatch[1];
      const items = supportText
        .split(/<li[^>]*>|<p[^>]*>|<br\s*\/?>/i)
        .map((s) => stripHtml(s))
        .filter((s) => s.length > 5);

      for (const item of items) {
        const valueMatch = item.match(/£[\d,]+(?:\.\d{2})?/);
        entry.support.push({
          provider: item.substring(0, 200),
          supportType: "Financial",
          value: valueMatch ? valueMatch[0].replace(/[£,]/g, "") : undefined,
        });
      }
    }

    if (
      entry.officers.length > 0 ||
      entry.support.length > 0 ||
      entry.purpose
    ) {
      entries.push(entry);
    }
  }

  return entries;
}

async function main() {
  console.log("APPG Register Importer");
  console.log("======================");

  const run = await createIngestionRun({});
  await updateIngestionRunStatus(run.id, {
    status: "running",
    startedAt: new Date(),
  });

  try {
    console.log(`Fetching: ${APPG_URL}`);
    const response = await fetch(APPG_URL, {
      headers: {
        "User-Agent":
          "UK-Political-Influence-Tracker/1.0 (civic transparency research)",
      },
    });

    if (!response.ok) {
      throw new Error(
        `Parliament.uk returned ${response.status}: ${response.statusText}`,
      );
    }

    const html = await response.text();
    console.log(`Fetched ${(html.length / 1024).toFixed(0)}KB of HTML`);

    const appgEntries = parseAppgHtml(html);
    console.log(
      `Parsed ${appgEntries.length} APPG entries from register`,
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
      url: APPG_URL,
      excerpt: `Parsed ${appgEntries.length} APPG entries from the register.`,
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
            });

            const title = `${officer.role} of ${appgEntry.appgName}`;
            const record = await upsertCanonicalRecord({
              title,
              summary: `${officer.name} serves as ${officer.role} of the All-Party Parliamentary Group on ${appgEntry.appgName}.`,
              recordType: "appg_officer",
              reviewStatus: "auto_ingested",
              directness: "direct",
              confidenceBand: "medium",
              sourceId: source.id,
              rawSourceRowId: rawRowIds[0],
              personId: person.id,
              appgId: appg.id,
            });

            if (record.isNew) {
              await insertAppgOfficerDetail({
                recordId: record.id,
                role: officer.role,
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
            const record = await upsertCanonicalRecord({
              title,
              summary: `${support.provider} provided ${support.supportType.toLowerCase()} support${support.value ? ` valued at £${support.value}` : ""} to the APPG on ${appgEntry.appgName}.`,
              recordType: "appg_support",
              amount: support.value,
              reviewStatus: "auto_ingested",
              directness: "direct",
              confidenceBand: "medium",
              sourceId: source.id,
              rawSourceRowId: rawRowIds[0],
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
