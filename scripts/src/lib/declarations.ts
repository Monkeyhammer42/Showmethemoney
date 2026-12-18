/**
 * Shared loader for registers made of declarations by named people (Lords, devolved
 * parliaments, ministers, business appointment advice, meetings).
 *
 * Each item is stored as a record linked to the person. An organisation is linked only when
 * the source names it in its own field (never guessed from free text). People matched by name
 * only are stored with directness "inferred", so the site labels them as such.
 */
import {
  getOrCreateSource,
  findOrCreatePerson,
  findOrCreateOrganisation,
  fetchAndStoreRaw,
  upsertCanonicalRecord,
  upsertInterestDetail,
  linkEntity,
  touchSourceSuccess,
  retireUnseenRecords,
  forEachConcurrent,
  importConcurrency,
  type EntityStrongId,
} from "../pipeline.js";
import { createIngestionRun, updateIngestionRunStatus, createIngestionRunItem } from "@workspace/db/queries";
import { personMatchKey } from "./new-sources-parse.js";
export { personMatchKey };
import { db, people, organisations } from "@workspace/db";
import { sql } from "drizzle-orm";

export type DeclPerson =
  | { kind: "ids"; name: string; chamber?: string; party?: string; constituency?: string; ids: EntityStrongId[]; nameScope: string }
  /** Match an existing person by name only (e.g. a minister named on GOV.UK). Inferred. */
  | { kind: "name"; name: string };

export type Declaration = {
  externalId: string;
  person: DeclPerson;
  category: string;
  text: string;
  title: string;
  date?: Date | null;
  amount?: string | null;
  recordType?: "interest" | "business_appointment" | "meeting";
  org?: { name: string; companyNumber?: string | null; nameScope: string } | null;
  /** Link to an organisation already on the site whose name is exactly this (no new organisation). Inferred. */
  existingOrgName?: string | null;
  raw: unknown;
};

export type LoadOptions = {
  sourceName: string;
  sourceType: "register_of_interests" | "other" | "parliamentary_record";
  sourceUrl: string;
  externalIdType: string;
  parseVersion: string;
  /** Mark this source's records missing from this read as no longer listed. Only for full reads. */
  retireUnseen?: boolean;
};


const normOrg = (n: string) =>
  n.toLowerCase().replace(/[’']/g, "").replace(/\b(ltd|limited|plc|llp|the)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
let orgIndex: Map<string, number[]> | null = null;
async function orgIdsByName(name: string): Promise<number[]> {
  if (!orgIndex) {
    orgIndex = new Map();
    const rows = await db.select({ id: organisations.id, name: organisations.name }).from(organisations);
    for (const r of rows) {
      const k = normOrg(r.name);
      if (k.length < 3) continue;
      orgIndex.set(k, [...(orgIndex.get(k) ?? []), r.id]);
    }
  }
  return orgIndex.get(normOrg(name)) ?? [];
}

let nameIndex: Map<string, number[]> | null = null;
let peerSurnameIndex: Map<string, number[]> | null = null;
let otherSurnames: Set<string> | null = null;
/**
 * People with this name. Peers are listed in Parliament's data by title ("Baroness Gustafsson",
 * "Lord Hanson of Flint") while GOV.UK often uses their first name and surname; when the full name
 * fits nobody, fall back to the one peer whose title surname is the same (only if exactly one).
 */
async function personIdsByName(name: string): Promise<number[]> {
  if (!nameIndex || !peerSurnameIndex) {
    nameIndex = new Map();
    peerSurnameIndex = new Map();
    otherSurnames = new Set();
    const rows = await db
      .select({ id: people.id, name: people.name, chamber: people.chamber })
      .from(people)
      .where(sql`${people.chamber} is not null`);
    for (const r of rows) {
      const k = personMatchKey(r.name);
      if (!k) continue;
      nameIndex.set(k, [...(nameIndex.get(k) ?? []), r.id]);
      if (r.chamber === "House of Lords" && /^(lord|baroness|baron|viscount|earl|the lord|the baroness)\b/i.test(r.name.trim())) {
        const surname = k.split(" of ")[0].trim();
        if (surname && !surname.includes(" ")) peerSurnameIndex.set(surname, [...(peerSurnameIndex.get(surname) ?? []), r.id]);
      } else {
        otherSurnames.add(k.split(" ").pop() ?? "");
      }
    }
  }
  const key = personMatchKey(name);
  const exact = nameIndex.get(key) ?? [];
  if (exact.length) return exact;
  const last = key.split(" ").pop() ?? "";
  // Never fall back when someone who is not a titled peer shares the surname (e.g. "Edward Davey"
  // must not become "Lord Davey of Chalk Farm" just because Sir Ed Davey is listed as "Ed").
  if (!key.includes(" ") || otherSurnames!.has(last)) return [];
  return peerSurnameIndex.get(last) ?? [];
}

export async function loadDeclarations(opts: LoadOptions, items: Declaration[]) {
  const startedAt = new Date();
  const run = await createIngestionRun({});
  await updateIngestionRunStatus(run.id, { status: "running", startedAt });
  const source = await getOrCreateSource({
    name: opts.sourceName,
    sourceType: opts.sourceType,
    url: opts.sourceUrl,
    excerpt: `Read ${items.length} entries.`,
  });
  const { rawRowIds } = await fetchAndStoreRaw(
    source.id,
    items.map((it, i) => ({ rowIndex: i, rawData: JSON.stringify(it.raw) })),
  );

  let created = 0;
  let updated = 0;
  let errored = 0;
  let unmatched = 0;
  await forEachConcurrent(items, importConcurrency(), async (it, i) => {
    try {
      let personId: number | undefined;
      let inferred = false;
      if (it.person.kind === "ids") {
        const p = await findOrCreatePerson({
          name: it.person.name,
          chamber: it.person.chamber,
          party: it.person.party,
          constituency: it.person.constituency,
          ids: it.person.ids,
          nameScope: it.person.nameScope,
          sourceId: source.id,
        });
        personId = p.id;
      } else {
        const ids = await personIdsByName(it.person.name);
        // Only link when exactly one person has that name; otherwise keep the record unlinked.
        if (ids.length === 1) {
          personId = ids[0];
          inferred = true;
        } else unmatched++;
      }

      let orgId: number | undefined;
      if (it.org?.name) {
        const o = await findOrCreateOrganisation({
          name: it.org.name,
          companiesHouseId: it.org.companyNumber ?? undefined,
          nameScope: it.org.nameScope,
          sourceId: source.id,
        });
        orgId = o.id;
      } else if (it.existingOrgName) {
        const ids = await orgIdsByName(it.existingOrgName);
        if (ids.length === 1) {
          orgId = ids[0];
          inferred = true;
        }
      }

      const rec = await upsertCanonicalRecord({
        title: it.title.slice(0, 255),
        summary: it.text,
        recordType: it.recordType ?? "interest",
        reviewStatus: "auto_ingested",
        directness: inferred ? "inferred" : "direct",
        confidenceBand: inferred ? "low" : "medium",
        date: it.date ?? undefined,
        amount: it.amount ?? undefined,
        sourceId: source.id,
        rawSourceRowId: rawRowIds[i],
        externalIdType: opts.externalIdType,
        externalId: it.externalId,
        parseVersion: opts.parseVersion,
        personId,
        organisationId: orgId,
      });
      if ((it.recordType ?? "interest") === "interest") {
        await upsertInterestDetail({
          recordId: rec.id,
          interestType: it.category,
          description: it.text,
          registeredDate: it.date ?? undefined,
        });
      }
      if (personId) await linkEntity(rec.id, { type: "person", id: personId });
      if (orgId) await linkEntity(rec.id, { type: "organisation", id: orgId });
      if (rec.isNew) created++;
      else updated++;
      await createIngestionRunItem({ runId: run.id, rawRowId: rawRowIds[i], rowIndex: i, recordId: rec.id, status: "completed" });
    } catch (err) {
      errored++;
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`  Entry ${i} failed: ${msg}`);
      await createIngestionRunItem({ runId: run.id, rawRowId: rawRowIds[i], rowIndex: i, status: "failed", errorMessage: msg });
    }
    if ((i + 1) % 200 === 0) console.log(`  Processed ${i + 1}/${items.length}`);
  });

  let retired = 0;
  if (opts.retireUnseen) retired = await retireUnseenRecords(source.id, startedAt, created + updated);
  await updateIngestionRunStatus(run.id, {
    status: "completed",
    completedAt: new Date(),
    recordsCreated: created,
    recordsUpdated: updated,
    recordsErrored: errored,
  });
  await touchSourceSuccess(source.id);
  console.log(
    `Done. New ${created}, updated ${updated}, failed ${errored}` +
      (unmatched ? `, ${unmatched} not linked to a person (name matched nobody, or more than one person)` : "") +
      (retired ? `, ${retired} no longer listed` : ""),
  );
  return { created, updated, errored, unmatched, retired, sourceId: source.id };
}

/** fetch with retries for slow or busy public sites. */
export async function fetchText(url: string, accept = "*/*"): Promise<string> {
  let last = "";
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 45000);
      const res = await fetch(url, {
        signal: ctrl.signal,
        headers: { Accept: accept, "User-Agent": "UK-Political-Interests-Tracker/1.0 (public records import)" },
      });
      clearTimeout(t);
      if (res.ok) return await res.text();
      last = `${res.status} ${res.statusText}`;
      if (res.status === 404) throw new Error(`Not found: ${url}`);
      if (res.status < 500 && res.status !== 429) throw new Error(`${last} for ${url}`);
    } catch (err) {
      last = err instanceof Error ? err.message : String(err);
      if (last.startsWith("Not found") || /^\d{3} /.test(last)) throw err;
    }
    await new Promise((r) => setTimeout(r, 1500 * attempt * attempt));
  }
  throw new Error(`Kept failing: ${url} (${last})`);
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
