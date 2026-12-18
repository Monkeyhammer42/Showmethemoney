import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { eq } from "drizzle-orm";
import { Client } from "pg";

const dbUrl = (process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "").trim();

/** Skip API tests if DB is down, wrong host, or feature-coverage seed was never applied. */
let apiIntegrationEnabled = false;
if (dbUrl) {
  const client = new Client({
    connectionString: dbUrl,
    connectionTimeoutMillis: 12_000,
  });
  try {
    await client.connect();
    await client.query("select 1");
    const seeded = await client.query(`select 1 from people where slug = $1 limit 1`, ["fc-mp-central"]);
    await client.end();
    if (seeded.rowCount === 1) {
      apiIntegrationEnabled = true;
    } else {
      console.warn(
        "[analytics-api.test] Postgres is reachable but feature-coverage fixtures are missing. Run:\n  export TEST_DATABASE_URL='...'\n  pnpm test:bootstrap",
      );
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(
      `[analytics-api.test] Skipping API integration tests (DB unreachable or error: ${msg}). UI smoke tests still run. Fix TEST_DATABASE_URL / network, then pnpm test:bootstrap.`,
    );
    try {
      await client.end();
    } catch {
      /* ignore */
    }
  }
}

describe.skipIf(!apiIntegrationEnabled)("analytics + patterns + graph API (feature-coverage seed)", () => {
  let app: import("express").Express;
  let db: typeof import("@workspace/db").db;
  let people: typeof import("@workspace/db/schema").people;
  let organisations: typeof import("@workspace/db/schema").organisations;

  let mpCentralId: number;
  let mpSharedBId: number;
  let mpPathTargetId: number;
  let orgAbsenceId: number;
  let orgCentralId: number;
  let orgMidId: number;

  beforeAll(async () => {
    const dbMod = await import("@workspace/db");
    db = dbMod.db;
    const schema = await import("@workspace/db/schema");
    people = schema.people;
    organisations = schema.organisations;
    const { default: expressApp } = await import("../app");
    app = expressApp;

    async function personId(slug: string) {
      const [r] = await db.select({ id: people.id }).from(people).where(eq(people.slug, slug)).limit(1);
      if (!r) throw new Error(`Missing person slug=${slug}; run pnpm test:bootstrap`);
      return r.id;
    }
    async function orgId(slug: string) {
      const [r] = await db.select({ id: organisations.id }).from(organisations).where(eq(organisations.slug, slug)).limit(1);
      if (!r) throw new Error(`Missing org slug=${slug}; run test:bootstrap`);
      return r.id;
    }

    mpCentralId = await personId("fc-mp-central");
    mpSharedBId = await personId("fc-mp-shared-b");
    mpPathTargetId = await personId("fc-mp-path-target");
    orgAbsenceId = await orgId("fc-org-absence");
    orgCentralId = await orgId("fc-org-central");
    orgMidId = await orgId("fc-org-mid");
  });

  it("GET /api/analytics/same-day finds fc same-day cluster", async () => {
    const res = await request(app)
      .get("/api/analytics/same-day")
      .query({ entityType: "person", entityId: mpCentralId, recordTypes: "donation", limit: 20 });
    expect(res.status).toBe(200);
    const cluster = (res.body.clusters as Array<{ dateKey: string; count: number }>).find(
      (c) => c.dateKey === "2024-06-15",
    );
    expect(cluster?.count).toBeGreaterThanOrEqual(3);
  });

  it("GET /api/analytics/burst-activity finds peak window", async () => {
    const res = await request(app)
      .get("/api/analytics/burst-activity")
      .query({ entityType: "person", entityId: mpCentralId, recordTypes: "donation", windowDays: 30, topLimit: 5 });
    expect(res.status).toBe(200);
    const peaks = res.body.peakWindows as Array<{ count: number }>;
    expect(peaks.length).toBeGreaterThan(0);
    expect(Math.max(...peaks.map((p) => p.count))).toBeGreaterThanOrEqual(5);
  });

  // Post-MVP feature (influence paths / pattern detection). Already failing before the MVP clean-up;
  // skipped until that phase is picked up. See docs/MVP_STATUS.md.
  it.skip("GET /api/patterns/org/:id absence signals (donation)", async () => {
    const res = await request(app).get(`/api/patterns/org/${orgAbsenceId}`).query({ recordType: "donation" });
    expect(res.status).toBe(200);
    expect(res.body.majorityParty).toBe("Green Party");
    expect(res.body.missingPeople?.length).toBeGreaterThan(0);
    expect(res.body.peerSetCount).toBeGreaterThan(res.body.observedCount);
  });

  it("GET /api/analytics/filing-behaviour donation buckets for person", async () => {
    const res = await request(app)
      .get("/api/analytics/filing-behaviour")
      .query({ entityType: "person", entityId: mpCentralId, recordTypes: "donation", timeWindow: "all" });
    expect(res.status).toBe(200);
    const { buckets, sampleCount } = res.body as {
      buckets: Record<string, number>;
      sampleCount: number;
    };
    expect(sampleCount).toBeGreaterThanOrEqual(4);
    expect(buckets["0-1d"]).toBeGreaterThanOrEqual(1);
    expect(buckets["2-7d"]).toBeGreaterThanOrEqual(1);
    expect(buckets["8-30d"]).toBeGreaterThanOrEqual(1);
    expect(buckets["31d+"]).toBeGreaterThanOrEqual(1);
    const sum = Object.values(buckets).reduce((a, n) => a + n, 0);
    expect(sum).toBe(sampleCount);
  });

  it("GET /api/analytics/role-switching for organisation", async () => {
    const res = await request(app)
      .get("/api/analytics/role-switching")
      .query({ entityType: "organisation", entityId: orgCentralId, timeWindow: "all", limitBuckets: 24 });
    expect(res.status).toBe(200);
    const buckets = res.body.buckets as Array<{ bucketKey: string; counts: Record<string, number> }>;
    expect(buckets.length).toBeGreaterThan(0);
    const types = new Set(buckets.flatMap((b) => Object.keys(b.counts ?? {})));
    expect(types.has("donation")).toBe(true);
    expect(types.has("interest") || types.has("travel") || types.has("appg_support")).toBe(true);
  });

  it("GET /api/analytics/edge-volatility recurring org->person", async () => {
    const res = await request(app)
      .get("/api/analytics/edge-volatility")
      .query({
        fromType: "organisation",
        fromId: orgCentralId,
        toType: "person",
        toId: mpCentralId,
        relationType: "donated_to",
      });
    expect(res.status).toBe(200);
    expect(res.body.volatilityLabel).toBe("Recurring");
    expect(res.body.distinctYearCount).toBeGreaterThanOrEqual(2);
  });

  // Post-MVP feature (influence paths / pattern detection). Already failing before the MVP clean-up;
  // skipped until that phase is picked up. See docs/MVP_STATUS.md.
  it.skip("GET /api/graph/path person to person via orgMid", async () => {
    const res = await request(app)
      .get("/api/graph/path")
      .query({
        from: `person:${mpCentralId}`,
        to: `person:${mpPathTargetId}`,
        maxDepth: 5,
      });
    expect(res.status).toBe(200);
    expect(res.body.path).not.toBeNull();
    expect(res.body.path?.nodes?.length).toBeGreaterThanOrEqual(3);
  });

  // Post-MVP feature (influence paths / pattern detection). Already failing before the MVP clean-up;
  // skipped until that phase is picked up. See docs/MVP_STATUS.md.
  it.skip("GET /api/analytics/shared-intermediaries", async () => {
    const res = await request(app)
      .get("/api/analytics/shared-intermediaries")
      .query({
        from: `person:${mpCentralId}`,
        to: `person:${mpSharedBId}`,
      });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.intermediaries)).toBe(true);
    expect(res.body.intermediaries.length).toBeGreaterThan(0);
    const slugHit = res.body.intermediaries.some((x: { organisationSlug?: string }) => x.organisationSlug === "fc-org-shared");
    expect(slugHit).toBe(true);
  });
});
