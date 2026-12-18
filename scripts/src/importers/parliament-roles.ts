/**
 * Import roles (government / opposition / parliamentary posts, committee memberships,
 * party affiliations, House memberships) for every person who has a Parliament member id.
 *
 * Source: UK Parliament Members API — GET /api/Members/{id}/Biography (no key needed).
 * Matching is by Parliament member id only, so every role here is a verified (direct) link.
 *
 * Run after `import:parliament-members`.
 *
 * Env:
 *   PARLIAMENT_ROLES_LIMIT      max people to process (default: all)
 *   PARLIAMENT_ROLES_DELAY_MS   pause between API calls (default 150) — be polite to the API
 *   PARLIAMENT_ROLES_MEMBER_ID  only this Parliament member id (for testing)
 */
import { db, people, personRoles } from "@workspace/db";
import { eq, isNotNull, sql } from "drizzle-orm";
import { createIngestionRun, updateIngestionRunStatus, createIngestionRunItem } from "@workspace/db/queries";
import { getOrCreateSource, touchSourceSuccess, pool } from "../pipeline.js";
import { parseBiography, type BiographyResponse } from "../lib/parliament-biography-parse.js";

/** Override only for testing against a local mock. */
const BASE = process.env.PARLIAMENT_API_BASE ?? "https://members-api.parliament.uk/api";

async function fetchBiography(memberId: number): Promise<BiographyResponse | null> {
  const maxAttempts = 6;
  let lastProblem = "";
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 30000);
      const res = await fetch(`${BASE}/Members/${memberId}/Biography`, {
        signal: controller.signal,
        headers: { Accept: "application/json", "User-Agent": "UK-Political-Interests-Tracker/1.0 (roles import)" },
      });
      clearTimeout(timer);
      if (res.status === 404) return null;
      if (res.ok) return (await res.json()) as BiographyResponse;
      lastProblem = `${res.status} ${res.statusText}`;
      if (res.status !== 429 && res.status < 500 && res.status !== 403) {
        throw new Error(`Members API ${lastProblem} for member ${memberId}`);
      }
      // Rate-limited or server trouble: wait (honouring Retry-After) and try again.
      const retryAfter = Number(res.headers.get("retry-after"));
      const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 2000 * attempt * attempt;
      await new Promise((r) => setTimeout(r, Math.min(waitMs, 60000)));
    } catch (err) {
      if (err instanceof Error && err.message.startsWith("Members API")) throw err;
      lastProblem = err instanceof Error ? err.message : String(err); // network error / timeout
      await new Promise((r) => setTimeout(r, 2000 * attempt * attempt));
    }
  }
  throw new Error(`Members API kept failing for member ${memberId} (${lastProblem})`);
}

async function main() {
  const limit = process.env.PARLIAMENT_ROLES_LIMIT ? Number(process.env.PARLIAMENT_ROLES_LIMIT) : undefined;
  const delayMs = Number(process.env.PARLIAMENT_ROLES_DELAY_MS ?? 150);
  const onlyMember = process.env.PARLIAMENT_ROLES_MEMBER_ID ? Number(process.env.PARLIAMENT_ROLES_MEMBER_ID) : undefined;

  console.log("Parliament Roles Importer");
  console.log("=========================");

  const source = await getOrCreateSource({
    name: "UK Parliament Members API — member career (posts, committees, party)",
    sourceType: "parliamentary_record",
    url: "https://members-api.parliament.uk/index.html",
    excerpt: "Government, opposition and parliamentary posts, committee memberships, party affiliations and House memberships as published by UK Parliament.",
  });

  const run = await createIngestionRun({ sourceId: source.id });
  await updateIngestionRunStatus(run.id, { status: "running", startedAt: new Date() });

  let q = db
    .select({ id: people.id, name: people.name, memberId: people.parliamentMemberId })
    .from(people)
    .where(onlyMember ? eq(people.parliamentMemberId, onlyMember) : isNotNull(people.parliamentMemberId))
    .orderBy(people.id)
    .$dynamic();
  if (limit && Number.isFinite(limit)) q = q.limit(limit);
  const targets = await q;
  console.log(`People with a Parliament id: ${targets.length}`);

  let created = 0;
  let updated = 0;
  let errored = 0;

  try {
    for (let i = 0; i < targets.length; i++) {
      const p = targets[i];
      const memberId = p.memberId!;
      try {
        const bio = await fetchBiography(memberId);
        const roles = bio ? parseBiography(memberId, bio) : [];
        for (const r of roles) {
          const result = await db
            .insert(personRoles)
            .values({
              personId: p.id,
              roleKind: r.roleKind,
              title: r.title,
              detail: r.detail,
              house: r.house,
              startDate: r.startDate,
              endDate: r.endDate,
              externalId: r.externalId,
              sourceUrl: r.sourceUrl,
              sourceId: source.id,
              directness: "direct",
              reviewStatus: "auto_ingested",
              lastSeenAt: new Date(),
            })
            .onConflictDoUpdate({
              target: personRoles.externalId,
              set: {
                personId: p.id,
                title: r.title,
                detail: r.detail,
                house: r.house,
                endDate: r.endDate,
                sourceUrl: r.sourceUrl,
                lastSeenAt: new Date(),
                updatedAt: new Date(),
              },
            })
            .returning({ inserted: sql<boolean>`(xmax = 0)` });
          if (result[0]?.inserted) created++;
          else updated++;
        }
        await createIngestionRunItem({ runId: run.id, rowIndex: i, status: "completed" });
      } catch (err) {
        errored++;
        if (errored <= 10) console.warn(`  could not import roles for ${p.name} (member ${memberId}):`, err instanceof Error ? err.message : err);
        await createIngestionRunItem({
          runId: run.id,
          rowIndex: i,
          status: "failed",
          errorMessage: `${p.name} (member ${memberId}): ${err instanceof Error ? err.message : String(err)}`,
        });
      }
      if ((i + 1) % 50 === 0) console.log(`  ${i + 1}/${targets.length} people — roles created=${created} updated=${updated} errors=${errored}`);
      if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
    }

    await updateIngestionRunStatus(run.id, {
      status: "completed",
      completedAt: new Date(),
      recordsCreated: created,
      recordsUpdated: updated,
      recordsErrored: errored,
    });
    await touchSourceSuccess(source.id);
    console.log(`Done. roles created=${created} updated=${updated} people errored=${errored}`);
  } catch (err) {
    await updateIngestionRunStatus(run.id, {
      status: "failed",
      completedAt: new Date(),
      recordsCreated: created,
      recordsUpdated: updated,
      recordsErrored: errored,
      errorMessage: err instanceof Error ? err.message : String(err),
    });
    throw err;
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Parliament roles importer failed:", err);
  process.exit(1);
});

