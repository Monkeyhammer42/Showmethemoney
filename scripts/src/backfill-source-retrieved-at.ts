import { eq, isNull } from "drizzle-orm";
import { db, pool, sources } from "@workspace/db";

async function main() {
  console.log("Backfill source retrieved_at");
  console.log("============================");

  // 1) Fill NULL retrieved_at with created_at (best available historical timestamp).
  const nullRows = await db
    .select({ id: sources.id, createdAt: sources.createdAt })
    .from(sources)
    .where(isNull(sources.retrievedAt));

  let backfilledFromCreatedAt = 0;
  for (const row of nullRows) {
    await db
      .update(sources)
      .set({
        retrievedAt: row.createdAt,
        updatedAt: new Date(),
      })
      .where(eq(sources.id, row.id));
    backfilledFromCreatedAt++;
  }

  console.log(`Done! Backfilled NULL retrieved_at: ${backfilledFromCreatedAt}`);
}

main()
  .catch((err) => {
    console.error("Backfill failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });

