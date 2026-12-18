/**
 * Companies House importer — company profile, officers (directors, secretaries…) and
 * individual persons with significant control (PSCs) for organisations we hold a
 * company number for (e.g. from Electoral Commission donor records).
 *
 * Needs a free API key: https://developer.company-information.service.gov.uk/
 * Put it in `.env` as COMPANIES_HOUSE_API_KEY (never commit it).
 *
 * Linking officers to people:
 *   Companies House does not publish anything that identifies an MP, so any officer
 *   whose name matches a person is stored as an INFERRED, UNREVIEWED possible match
 *   (match_method = "name_only"). It is shown with an "Inferred — name match only"
 *   label and can be confirmed or rejected by an admin. It is never treated as verified.
 *
 * Usage:
 *   pnpm --filter @workspace/scripts import:companies-house
 *   pnpm --filter @workspace/scripts import:companies-house -- --company 01234567 --company SC123456
 *
 * Env:
 *   COMPANIES_HOUSE_API_KEY   required
 *   CH_LIMIT                  max companies this run (default 500)
 *   CH_REFRESH_DAYS           skip companies fetched more recently than this (default 30)
 *   CH_DELAY_MS               pause between API calls (default 550 — API allows 600 calls / 5 min)
 */
import { db, organisations, people, chCompanyCache, chOfficers, chPscIndividuals, chPersonMatches, chImportRuns } from "@workspace/db";
import { and, eq, isNotNull, lt, or, isNull, sql } from "drizzle-orm";
import { normaliseCompanyNumber, ensureEntityIdentity, pool } from "../pipeline.js";
import {
  parseOfficers,
  parsePscIndividuals,
  personNameMatchKey,
  type ChOfficerItem,
  type ChPscItem,
} from "../lib/companies-house-parse.js";

/** Override only for testing against a local mock. */
const API = process.env.CH_API_BASE ?? "https://api.company-information.service.gov.uk";

const key = (process.env.COMPANIES_HOUSE_API_KEY ?? "").trim();
const delayMs = Number(process.env.CH_DELAY_MS ?? 550);
const limit = Number(process.env.CH_LIMIT ?? 500);
const refreshDays = Number(process.env.CH_REFRESH_DAYS ?? 30);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function chGet<T>(path: string): Promise<T | null> {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const res = await fetch(`${API}${path}`, {
      headers: {
        Authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}`,
        Accept: "application/json",
      },
    });
    if (delayMs > 0) await sleep(delayMs);
    if (res.status === 404) return null;
    if (res.status === 401) throw new Error("Companies House rejected the API key (401). Check COMPANIES_HOUSE_API_KEY in .env.");
    if (res.ok) return (await res.json()) as T;
    if (res.status === 429 || res.status >= 500) {
      const wait = res.status === 429 ? 60_000 : 2_000 * attempt;
      console.warn(`  CH ${res.status} on ${path} — waiting ${Math.round(wait / 1000)}s`);
      await sleep(wait);
      continue;
    }
    throw new Error(`Companies House ${res.status} ${res.statusText} on ${path}`);
  }
  throw new Error(`Companies House kept failing on ${path}`);
}

async function fetchAllOfficers(n: string): Promise<ChOfficerItem[]> {
  const all: ChOfficerItem[] = [];
  for (let start = 0; start < 1000; start += 100) {
    const page = await chGet<{ items?: ChOfficerItem[]; total_results?: number }>(
      `/company/${n}/officers?items_per_page=100&start_index=${start}`,
    );
    const items = page?.items ?? [];
    all.push(...items);
    if (items.length < 100 || all.length >= (page?.total_results ?? 0)) break;
  }
  return all;
}

type PersonIndex = Map<string, Array<{ id: number; name: string }>>;

async function buildPersonIndex(): Promise<PersonIndex> {
  // Only people we know are politicians (have a Parliament id) are candidates.
  const rows = await db.select({ id: people.id, name: people.name }).from(people).where(isNotNull(people.parliamentMemberId));
  const idx: PersonIndex = new Map();
  for (const r of rows) {
    const k = personNameMatchKey(r.name);
    if (!k || !k.includes(" ")) continue;
    if (!idx.has(k)) idx.set(k, []);
    idx.get(k)!.push(r);
  }
  return idx;
}

async function recordNameOnlyMatch(opts: {
  personId: number;
  organisationId: number | null;
  chOfficerRowId?: number;
  chPscRowId?: number;
}): Promise<boolean> {
  const existing = await db
    .select({ id: chPersonMatches.id })
    .from(chPersonMatches)
    .where(
      and(
        eq(chPersonMatches.personId, opts.personId),
        opts.chOfficerRowId != null
          ? eq(chPersonMatches.chOfficerId, opts.chOfficerRowId)
          : eq(chPersonMatches.chPscIndividualId, opts.chPscRowId!),
      ),
    )
    .limit(1);
  if (existing[0]) return false;
  await db.insert(chPersonMatches).values({
    chOfficerId: opts.chOfficerRowId ?? null,
    chPscIndividualId: opts.chPscRowId ?? null,
    personId: opts.personId,
    organisationId: opts.organisationId,
    matchScore: null, // no scores
    matchMethod: "name_only",
    reviewStatus: "unreviewed",
  });
  return true;
}

async function importCompany(n: string, organisationId: number | null, personIdx: PersonIndex) {
  const profile = await chGet<Record<string, unknown>>(`/company/${n}`);
  if (!profile) return { found: false, officers: 0, pscs: 0, matches: 0 };
  const officersRaw = await fetchAllOfficers(n);
  const pscRaw = await chGet<{ items?: ChPscItem[] }>(`/company/${n}/persons-with-significant-control?items_per_page=100`);

  await db
    .insert(chCompanyCache)
    .values({ companyNumber: n, profileJson: profile, officersJson: officersRaw, pscsJson: pscRaw?.items ?? [] })
    .onConflictDoUpdate({
      target: chCompanyCache.companyNumber,
      set: { profileJson: profile, officersJson: officersRaw, pscsJson: pscRaw?.items ?? [], fetchedAt: new Date() },
    });

  if (organisationId != null) {
    const type = typeof profile.type === "string" ? profile.type : null;
    await db
      .update(organisations)
      .set({ orgType: sql`coalesce(${organisations.orgType}, ${type})`, companiesHouseId: n, updatedAt: new Date() })
      .where(eq(organisations.id, organisationId));
    await ensureEntityIdentity({ type: "organisation", id: organisationId }, "companies_house_number", n);
  }

  let matches = 0;
  const officers = parseOfficers(officersRaw);
  for (const o of officers) {
    const [row] = await db
      .insert(chOfficers)
      .values({
        companyNumber: n,
        chOfficerId: o.chOfficerId,
        name: o.name,
        officerRole: o.officerRole,
        appointedOn: o.appointedOn,
        resignedOn: o.resignedOn,
        rawFragment: { dobMonth: o.dobMonth, dobYear: o.dobYear, displayName: o.displayName },
      })
      .onConflictDoUpdate({
        target: [chOfficers.companyNumber, chOfficers.chOfficerId],
        set: { name: o.name, officerRole: o.officerRole, resignedOn: o.resignedOn, fetchedAt: new Date() },
      })
      .returning({ id: chOfficers.id });
    if (o.officerRole.startsWith("corporate")) continue;
    for (const p of personIdx.get(personNameMatchKey(o.displayName)) ?? []) {
      if (await recordNameOnlyMatch({ personId: p.id, organisationId, chOfficerRowId: row.id })) matches++;
    }
  }

  const pscs = parsePscIndividuals(pscRaw?.items);
  for (const p of pscs) {
    const [row] = await db
      .insert(chPscIndividuals)
      .values({
        companyNumber: n,
        chPscId: p.chPscId,
        name: p.displayName,
        notifiedOn: p.notifiedOn,
        ceasedOn: p.ceasedOn,
        dobMonth: p.dobMonth,
        dobYear: p.dobYear,
      })
      .onConflictDoUpdate({
        target: [chPscIndividuals.companyNumber, chPscIndividuals.chPscId],
        set: { name: p.displayName, ceasedOn: p.ceasedOn, fetchedAt: new Date() },
      })
      .returning({ id: chPscIndividuals.id });
    for (const person of personIdx.get(personNameMatchKey(p.displayName)) ?? []) {
      if (await recordNameOnlyMatch({ personId: person.id, organisationId, chPscRowId: row.id })) matches++;
    }
  }
  return { found: true, officers: officers.length, pscs: pscs.length, matches };
}

function cliCompanyNumbers(): string[] {
  const out: string[] = [];
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--company" && argv[i + 1]) out.push(argv[++i]);
  }
  return out.map((c) => normaliseCompanyNumber(c)).filter((c): c is string => !!c);
}

async function main() {
  console.log("Companies House Importer");
  console.log("========================");
  if (!key) {
    console.error(
      "COMPANIES_HOUSE_API_KEY is not set.\n" +
        "1. Register free at https://developer.company-information.service.gov.uk/\n" +
        "2. Create an application and a REST API key\n" +
        "3. Add COMPANIES_HOUSE_API_KEY=<your key> to the .env file in the project folder",
    );
    process.exit(1);
  }

  const [run] = await db.insert(chImportRuns).values({ status: "running", triggeredBy: "cli" }).returning({ id: chImportRuns.id });

  const explicit = cliCompanyNumbers();
  let targets: Array<{ companyNumber: string; organisationId: number | null }>;
  if (explicit.length) {
    targets = [];
    for (const n of explicit) {
      const [org] = await db.select({ id: organisations.id }).from(organisations).where(eq(organisations.companiesHouseId, n)).limit(1);
      targets.push({ companyNumber: n, organisationId: org?.id ?? null });
    }
  } else {
    const cutoff = new Date(Date.now() - refreshDays * 24 * 3600 * 1000);
    const rows = await db
      .select({ id: organisations.id, ch: organisations.companiesHouseId })
      .from(organisations)
      .leftJoin(chCompanyCache, eq(chCompanyCache.companyNumber, organisations.companiesHouseId))
      .where(and(isNotNull(organisations.companiesHouseId), or(isNull(chCompanyCache.id), lt(chCompanyCache.fetchedAt, cutoff))))
      .orderBy(organisations.id)
      .limit(limit);
    targets = rows
      .map((r) => ({ companyNumber: normaliseCompanyNumber(r.ch) ?? "", organisationId: r.id }))
      .filter((t) => t.companyNumber);
  }
  console.log(`Companies to fetch: ${targets.length}`);

  const personIdx = await buildPersonIndex();
  let ok = 0;
  let missing = 0;
  let failed = 0;
  let matches = 0;
  try {
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      try {
        const r = await importCompany(t.companyNumber, t.organisationId, personIdx);
        if (r.found) ok++;
        else missing++;
        matches += r.matches;
      } catch (err) {
        failed++;
        console.warn(`  ${t.companyNumber}: ${err instanceof Error ? err.message : String(err)}`);
        if (err instanceof Error && err.message.includes("401")) throw err;
      }
      if ((i + 1) % 25 === 0) console.log(`  ${i + 1}/${targets.length} ok=${ok} not-found=${missing} failed=${failed} possible-matches=${matches}`);
    }
    await db.update(chImportRuns).set({ status: "completed", completedAt: new Date() }).where(eq(chImportRuns.id, run.id));
    console.log(
      `Done. fetched=${ok} not-found=${missing} failed=${failed} new name-only possible matches (need review)=${matches}`,
    );
  } catch (err) {
    await db
      .update(chImportRuns)
      .set({ status: "failed", completedAt: new Date(), errorMessage: err instanceof Error ? err.message : String(err) })
      .where(eq(chImportRuns.id, run.id));
    throw err;
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Companies House importer failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
