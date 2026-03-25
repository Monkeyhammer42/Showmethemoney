import { db, people } from "@workspace/db";
import { eq } from "drizzle-orm";
import { createIngestionRun, updateIngestionRunStatus, createIngestionRunItem } from "@workspace/db/queries";
import { ensureEntityIdentity, pool } from "../pipeline.js";

const BASE = "https://members-api.parliament.uk/api";
const TAKE = 20; // API max

type ApiMember = {
  id?: number;
  nameDisplayAs?: string | null;
  nameListAs?: string | null;
  latestParty?: { name?: string | null } | null;
  latestHouseMembership?: {
    house?: number | null;
    membershipFrom?: string | null;
  } | null;
};

type MembersSearchResponse = {
  totalResults?: number;
  items?: Array<{ value?: ApiMember }>;
};

type UpsertResult = {
  created: number;
  updated: number;
  skipped: number;
};

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/['']/g, "")
    .replace(/\b(rt hon|mp|cbe|obe|mbe|sir|dame|lord|baroness|dr|prof)\b/gi, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");
}

function getHouseLabel(n: number | null | undefined): string | null {
  if (n === 1) return "House of Commons";
  if (n === 2) return "House of Lords";
  return null;
}

async function fetchMembersBatch(skip: number, isCurrentMember?: boolean): Promise<MembersSearchResponse> {
  const url = new URL(`${BASE}/Members/Search`);
  url.searchParams.set("skip", String(skip));
  url.searchParams.set("take", String(TAKE));
  if (typeof isCurrentMember === "boolean") url.searchParams.set("IsCurrentMember", String(isCurrentMember));
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "UK-Political-Influence-Tracker/1.0 (full import)",
    },
  });
  if (!response.ok) {
    throw new Error(`Members API returned ${response.status}: ${response.statusText}`);
  }
  return (await response.json()) as MembersSearchResponse;
}

async function upsertMember(member: ApiMember): Promise<UpsertResult> {
  const memberId = member.id;
  if (memberId == null) return { created: 0, updated: 0, skipped: 1 };
  const name = (member.nameDisplayAs ?? member.nameListAs ?? "").trim();
  if (!name) return { created: 0, updated: 0, skipped: 1 };
  const baseSlug = slugify(name);
  const party = member.latestParty?.name?.trim() || null;
  const chamber = getHouseLabel(member.latestHouseMembership?.house ?? null);
  const constituency = (member.latestHouseMembership?.membershipFrom ?? "").trim() || null;

  const byParliamentId = await db
    .select({ id: people.id, slug: people.slug })
    .from(people)
    .where(eq(people.parliamentMemberId, memberId))
    .limit(1);

  if (byParliamentId[0]) {
    // Keep existing slug to avoid unique-key collisions from changing canonical slugs mid-import.
    await db
      .update(people)
      .set({
        name,
        party,
        chamber,
        constituency,
        updatedAt: new Date(),
      })
      .where(eq(people.id, byParliamentId[0].id));
    await ensureEntityIdentity(
      { type: "person", id: byParliamentId[0].id },
      "parliament_member_id",
      String(memberId),
    );
    await ensureEntityIdentity(
      { type: "person", id: byParliamentId[0].id },
      "people_slug",
      byParliamentId[0].slug,
    );
    return { created: 0, updated: 1, skipped: 0 };
  }

  const bySlug = await db
    .select({ id: people.id, parliamentMemberId: people.parliamentMemberId })
    .from(people)
    .where(eq(people.slug, baseSlug))
    .limit(1);
  if (bySlug[0]) {
    // If this slug is already linked to a different member, skip rather than fail the full run.
    if (
      bySlug[0].parliamentMemberId != null &&
      bySlug[0].parliamentMemberId !== memberId
    ) {
      return { created: 0, updated: 0, skipped: 1 };
    }
    await db
      .update(people)
      .set({
        name,
        party,
        chamber,
        constituency,
        parliamentMemberId: memberId,
        updatedAt: new Date(),
      })
      .where(eq(people.id, bySlug[0].id));
    const slugRow = await db
      .select({ id: people.id, slug: people.slug })
      .from(people)
      .where(eq(people.id, bySlug[0].id))
      .limit(1);
    if (slugRow[0]) {
      await ensureEntityIdentity(
        { type: "person", id: slugRow[0].id },
        "parliament_member_id",
        String(memberId),
      );
      await ensureEntityIdentity(
        { type: "person", id: slugRow[0].id },
        "people_slug",
        slugRow[0].slug,
      );
    }
    return { created: 0, updated: 1, skipped: 0 };
  }

  const slug = `${baseSlug}-${memberId}`;
  const [inserted] = await db
    .insert(people)
    .values({
      name,
      slug,
      party,
      chamber,
      constituency,
      parliamentMemberId: memberId,
    })
    .returning({ id: people.id, slug: people.slug });
  await ensureEntityIdentity(
    { type: "person", id: inserted.id },
    "parliament_member_id",
    String(memberId),
  );
  await ensureEntityIdentity({ type: "person", id: inserted.id }, "people_slug", inserted.slug);
  return { created: 1, updated: 0, skipped: 0 };
}

async function main() {
  const currentOnly = (process.env.PARLIAMENT_CURRENT_ONLY ?? "false").toLowerCase() === "true";
  const maxBatches = Number(process.env.PARLIAMENT_MAX_BATCHES ?? 500);

  console.log("Parliament Members Importer");
  console.log("===========================");
  console.log(`currentOnly=${currentOnly} maxBatches=${maxBatches}`);

  const run = await createIngestionRun({});
  await updateIngestionRunStatus(run.id, { status: "running", startedAt: new Date() });

  let created = 0;
  let updated = 0;
  let skipped = 0;
  let errored = 0;
  let processed = 0;

  try {
    for (let batch = 0, skip = 0; batch < maxBatches; batch += 1, skip += TAKE) {
      const payload = await fetchMembersBatch(skip, currentOnly ? true : undefined);
      const items = payload.items ?? [];
      if (items.length === 0) break;

      for (let i = 0; i < items.length; i += 1) {
        const value = items[i]?.value;
        if (!value) {
          skipped += 1;
          await createIngestionRunItem({
            runId: run.id,
            rowIndex: skip + i,
            status: "failed",
            errorMessage: "Missing member value",
          });
          continue;
        }
        try {
          const result = await upsertMember(value);
          created += result.created;
          updated += result.updated;
          skipped += result.skipped;
          processed += 1;
          await createIngestionRunItem({
            runId: run.id,
            rowIndex: skip + i,
            status: "completed",
          });
        } catch (rowErr) {
          errored += 1;
          await createIngestionRunItem({
            runId: run.id,
            rowIndex: skip + i,
            status: "failed",
            errorMessage: rowErr instanceof Error ? rowErr.message : String(rowErr),
          });
          continue;
        }
      }

      if (items.length < TAKE) break;
    }

    await updateIngestionRunStatus(run.id, {
      status: "completed",
      completedAt: new Date(),
      recordsCreated: created,
      recordsUpdated: updated,
      recordsErrored: errored,
    });
    console.log(`Done. processed=${processed} created=${created} updated=${updated} skipped=${skipped} errored=${errored}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await updateIngestionRunStatus(run.id, {
      status: "failed",
      completedAt: new Date(),
      recordsCreated: created,
      recordsUpdated: updated,
      recordsErrored: errored,
      errorMessage: message,
    });
    throw err;
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Parliament importer failed:", err);
  process.exit(1);
});

