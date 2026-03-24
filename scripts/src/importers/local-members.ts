import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { and, eq, inArray } from "drizzle-orm";
import { createIngestionRun, updateIngestionRunStatus } from "@workspace/db/queries";
import { councils, people, wards, councilMemberships } from "@workspace/db";
import { db } from "@workspace/db/ingestion/pipeline";
import { getOrCreateSource, pool } from "../pipeline.js";

const DEFAULT_MEMBERS_CSV_URL =
  "https://opendata.arcgis.com/datasets/095ffa990984427d83bbf1ddac04fe6c_5.csv";
const MEMBERS_CSV_URL = process.env.LOCAL_MEMBERS_CSV_URL || DEFAULT_MEMBERS_CSV_URL;
/** When CSV has no council column, use this name to match a council (best-effort). */
const DEFAULT_COUNCIL_NAME = process.env.LOCAL_DEFAULT_COUNCIL_NAME || "York";

type MemberRow = {
  councillorName: string;
  councilName?: string;
  councilGssCode?: string;
  wardName?: string;
  party?: string;
  role?: string;
};

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");
}

function parseCsv(content: string): string[][] {
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let inQuotes = false;

  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    const next = content[i + 1];

    if (ch === '"') {
      if (inQuotes && next === '"') {
        field += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (ch === "," && !inQuotes) {
      row.push(field);
      field = "";
      continue;
    }

    if ((ch === "\n" || ch === "\r") && !inQuotes) {
      if (ch === "\r" && next === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((v) => v.trim().length > 0)) rows.push(row);
      row = [];
      continue;
    }

    field += ch;
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((v) => v.trim().length > 0)) rows.push(row);
  }

  return rows;
}

function pickField(record: Record<string, string>, candidates: string[]): string {
  for (const key of candidates) {
    const v = record[key];
    if (v && v.trim()) return v.trim();
  }
  return "";
}

function normaliseRows(rows: string[][]): MemberRow[] {
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const out: MemberRow[] = [];

  for (let i = 1; i < rows.length; i++) {
    const values = rows[i];
    const record: Record<string, string> = {};
    for (let j = 0; j < headers.length; j++) {
      record[headers[j]] = (values[j] ?? "").trim();
    }

    // Prefer councillor/member fields over a generic "name" column.
    const wardName = pickField(record, ["ward", "ward_name", "electoral_division"]);
    const councillorName = pickField(record, [
      "councillor_name",
      "councillor",
      "member_name",
      "member",
      "full_name",
      "name",
    ]);
    if (!councillorName) continue;

    // Guard against CSVs where "name" is actually the ward name.
    const councillorLooksLikeWard =
      councillorName.trim().toLowerCase() === wardName.trim().toLowerCase() ||
      /\bward\b/i.test(councillorName) && /\bward\b/i.test(wardName);
    const councillorEndsWithWard = /\sward$/i.test(councillorName);
    if ((councillorLooksLikeWard && wardName) || (councillorEndsWithWard && !wardName)) continue;

    out.push({
      councillorName,
      councilName: pickField(record, ["council", "council_name", "authority", "local_authority"]),
      councilGssCode: pickField(record, [
        "council_gss_code",
        "gss_code",
        "gss",
        "authority_code",
        "local_authority_code",
        "ons_code",
      ]),
      wardName,
      party: pickField(record, ["party", "political_party", "political_group"]),
      role: pickField(record, ["role", "position", "title"]),
    });
  }

  return out;
}

const COUNCIL_SUFFIXES = [
  " Borough Council",
  " City Council",
  " District Council",
  " County Council",
  " Council",
  " Borough",
  " District",
  " City",
  " County",
  " LPA",
];

function councilNameToKey(name: string): string {
  let s = name.trim().toLowerCase();
  s = s.replace(/\s+LPA$/i, "");
  s = s.replace(/^city of\s+/i, "");
  s = s.replace(/^borough of\s+/i, "");
  s = s.replace(/^district of\s+/i, "");
  s = s.replace(/^county of\s+/i, "");
  for (const suffix of COUNCIL_SUFFIXES) {
    const clean = suffix.trim().toLowerCase();
    if (clean && s.endsWith(clean)) {
      s = s.slice(0, -clean.length).trim();
    }
  }
  return s.replace(/[^a-z0-9]+/g, "");
}

function councilNameToSlugCandidates(name: string): string[] {
  if (!name?.trim()) return [];
  const normalized = name.trim();
  const slugs = new Set<string>();
  const stripped = normalized
    .replace(/\s+LPA$/i, "")
    .replace(/^city of\s+/i, "")
    .replace(/^borough of\s+/i, "")
    .replace(/^district of\s+/i, "")
    .replace(/^county of\s+/i, "")
    .trim();
  slugs.add(slugify(stripped));
  slugs.add(slugify(normalized.replace(/\s+LPA$/i, "")));
  for (const suffix of COUNCIL_SUFFIXES) {
    if (normalized.endsWith(suffix)) {
      const without = normalized.slice(0, -suffix.length).trim();
      if (without) slugs.add(slugify(without));
    }
  }
  return [...slugs];
}

async function findCouncilId(
  member: MemberRow,
  slugToId: Map<string, number>,
  councilKeyToId: Map<string, number>,
  gssToId: Map<string, number>,
): Promise<number | null> {
  const rawGss = (member.councilGssCode ?? "").trim().toUpperCase();
  if (rawGss && gssToId.has(rawGss)) {
    return gssToId.get(rawGss) ?? null;
  }

  const name = member.councilName?.trim();
  if (!name) return null;
  for (const slug of councilNameToSlugCandidates(name)) {
    const id = slugToId.get(slug);
    if (id) return id;
  }

  const key = councilNameToKey(name);
  return councilKeyToId.get(key) ?? null;
}

async function main() {
  console.log("Local Members Importer (CSV)");
  console.log("============================");

  const run = await createIngestionRun({});
  await updateIngestionRunStatus(run.id, {
    status: "running",
    startedAt: new Date(),
  });

  try {
    console.log(`Fetching: ${MEMBERS_CSV_URL}`);
    const response = await fetch(MEMBERS_CSV_URL, {
      headers: {
        Accept: "text/csv, text/plain;q=0.9, */*;q=0.8",
        "User-Agent": "UK-Political-Influence-Tracker/1.0 (civic transparency research)",
      },
    });
    if (!response.ok) {
      throw new Error(
        `Members CSV source returned ${response.status}: ${response.statusText}`,
      );
    }
    const csv = await response.text();
    const rows = parseCsv(csv);
    const members = normaliseRows(rows);
    console.log(`Parsed ${members.length} member rows`);

    const source = await getOrCreateSource({
      name: "Local Council Members CSV",
      sourceType: "other",
      url: MEMBERS_CSV_URL,
      excerpt: `Imported ${members.length} member rows from CSV feed.`,
    });

    const doCleanup = (process.env.LOCAL_MEMBERS_CLEANUP ?? "0") === "1";
    if (doCleanup) {
      console.log(`Cleanup enabled: purging memberships/people for sourceId=${source.id}`);

      const membershipRows = await db
        .select({ personId: councilMemberships.personId, wardId: councilMemberships.wardId })
        .from(councilMemberships)
        .where(eq(councilMemberships.sourceId, source.id));

      const personIds = [...new Set(membershipRows.map((r) => r.personId))];
      const wardIds = [...new Set(membershipRows.map((r) => r.wardId).filter((v): v is number => v != null))];

      if (personIds.length > 0) {
        await db.delete(councilMemberships).where(eq(councilMemberships.sourceId, source.id));

        const remaining = await db
          .select({ personId: councilMemberships.personId })
          .from(councilMemberships)
          .where(inArray(councilMemberships.personId, personIds));
        const remainingSet = new Set(remaining.map((r) => r.personId));
        const toDelete = personIds.filter((id) => !remainingSet.has(id));
        if (toDelete.length > 0) {
          await db
            .delete(people)
            .where(and(inArray(people.id, toDelete), eq(people.chamber, "Local Council")));
        }
      } else {
        // Still delete memberships (covers case where no membershipRows were returned).
        await db.delete(councilMemberships).where(eq(councilMemberships.sourceId, source.id));
      }

      if (wardIds.length > 0) {
        const remainingWard = await db
          .select({ wardId: councilMemberships.wardId })
          .from(councilMemberships)
          .where(inArray(councilMemberships.wardId, wardIds));
        const remainingWardSet = new Set(remainingWard.map((r) => r.wardId).filter((v): v is number => v != null));
        const toDeleteWards = wardIds.filter((id) => !remainingWardSet.has(id));
        if (toDeleteWards.length > 0) {
          await db.delete(wards).where(inArray(wards.id, toDeleteWards));
        }
      }
    }

    const councilRows = await db
      .select({ id: councils.id, slug: councils.slug, name: councils.name, gssCode: councils.gssCode })
      .from(councils);
    const slugToId = new Map<string, number>();
    const councilKeyToId = new Map<string, number>();
    const gssToId = new Map<string, number>();
    for (const c of councilRows) {
      slugToId.set(c.slug, c.id);
      councilKeyToId.set(councilNameToKey(c.name), c.id);
      // Some council data uses ONS/GSS style identifiers.
      const maybeGss = c.gssCode;
      if (maybeGss) gssToId.set(maybeGss.trim().toUpperCase(), c.id);
    }
    console.log(`Loaded ${slugToId.size} councils for name matching`);

    let createdPeople = 0;
    let createdMemberships = 0;
    let skipped = 0;
    let errored = 0;
    let skippedUnmatchedCouncil = 0;
    let skippedDuplicateMembership = 0;
    let usedDefaultCouncilFallback = 0;
    const allowDefaultCouncilFallback = (process.env.LOCAL_ALLOW_DEFAULT_COUNCIL ?? "0") === "1";
    const unmatchedCouncilRows: MemberRow[] = [];

    for (const member of members) {
      try {
        const effectiveMember: MemberRow = {
          ...member,
          councilName: member.councilName?.trim() || (allowDefaultCouncilFallback ? DEFAULT_COUNCIL_NAME : undefined),
        };
        if (!member.councilName?.trim() && allowDefaultCouncilFallback) {
          usedDefaultCouncilFallback++;
        }
        const councilId = await findCouncilId(
          effectiveMember,
          slugToId,
          councilKeyToId,
          gssToId,
        );
        if (!councilId) {
          skipped++;
          skippedUnmatchedCouncil++;
          continue;
        }

        const personSlug = slugify(member.councillorName);
        let personId: number;
        const existingPerson = await db
          .select({ id: people.id })
          .from(people)
          .where(eq(people.slug, personSlug))
          .limit(1);

        if (existingPerson.length > 0) {
          personId = existingPerson[0].id;
          await db
            .update(people)
            .set({
              name: member.councillorName,
              party: member.party || null,
              chamber: "Local Council",
              updatedAt: new Date(),
            })
            .where(eq(people.id, personId));
        } else {
          const inserted = await db
            .insert(people)
            .values({
              name: member.councillorName,
              slug: personSlug,
              party: member.party || null,
              chamber: "Local Council",
              constituency: null,
            })
            .returning({ id: people.id });
          personId = inserted[0].id;
          createdPeople++;
        }

        let wardId: number | null = null;
        if (member.wardName) {
          const wardSlug = slugify(member.wardName);
          const existingWard = await db
            .select({ id: wards.id })
            .from(wards)
            .where(and(eq(wards.councilId, councilId), eq(wards.slug, wardSlug)))
            .limit(1);
          if (existingWard.length > 0) {
            wardId = existingWard[0].id;
          } else {
            const insertedWard = await db
              .insert(wards)
              .values({
                councilId,
                slug: wardSlug,
                name: member.wardName,
                gssCode: null,
              })
              .returning({ id: wards.id });
            wardId = insertedWard[0].id;
          }
        }

        const role = member.role || "councillor";
        const existingMembership = await db
          .select({ id: councilMemberships.id })
          .from(councilMemberships)
          .where(
            and(
              eq(councilMemberships.personId, personId),
              eq(councilMemberships.councilId, councilId),
              eq(councilMemberships.role, role),
            ),
          )
          .limit(1);

        if (existingMembership.length === 0) {
          await db.insert(councilMemberships).values({
            personId,
            councilId,
            wardId,
            role,
            party: member.party || null,
            validFrom: null,
            validTo: null,
            sourceId: source.id,
          });
          createdMemberships++;
        } else {
          skippedDuplicateMembership++;
        }
      } catch (err) {
        errored++;
        console.error(
          `  Member row failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    await updateIngestionRunStatus(run.id, {
      status: "completed",
      completedAt: new Date(),
      recordsCreated: createdPeople + createdMemberships,
      recordsUpdated: 0,
      recordsErrored: errored,
    });

    if (unmatchedCouncilRows.length > 0) {
      const outPath = join(process.cwd(), ".cache", "import-uncategorised", "local-members-unmatched-council.jsonl");
      try {
        await mkdir(dirname(outPath), { recursive: true });
        const lines = unmatchedCouncilRows.map((m) =>
          JSON.stringify({
            kind: "local_members_unmatched_council",
            csvUrl: MEMBERS_CSV_URL,
            councillorName: m.councillorName,
            councilName: m.councilName,
            councilGssCode: m.councilGssCode,
            wardName: m.wardName,
            party: m.party,
            role: m.role,
          }),
        );
        await writeFile(outPath, `${lines.join("\n")}\n`, "utf8");
        console.log(
          `Assessment: wrote ${unmatchedCouncilRows.length} unmatched council rows to ${outPath} (for import:assessment / manual QA).`,
        );
      } catch (e) {
        console.warn("Could not write local-members unmatched council assessment file:", e);
      }
    }

    console.log(
      `\nDone! Created people: ${createdPeople}, Created memberships: ${createdMemberships}, Skipped: ${skipped}, Errored: ${errored}`,
    );
    console.log(
      `Local members diagnostics: unmatchedCouncil=${skippedUnmatchedCouncil}, duplicateMembership=${skippedDuplicateMembership}, defaultCouncilFallbackUsed=${usedDefaultCouncilFallback}`,
    );
    if (!process.env.LOCAL_MEMBERS_CSV_URL) {
      console.log(
        "Note: using default public CSV feed. For your own feed, set LOCAL_MEMBERS_CSV_URL.",
      );
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`Import failed: ${msg}`);
    await updateIngestionRunStatus(run.id, {
      status: "failed",
      completedAt: new Date(),
      errorMessage: msg,
    });
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
