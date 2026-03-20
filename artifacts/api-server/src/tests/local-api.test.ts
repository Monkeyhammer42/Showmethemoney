import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { Client } from "pg";

const dbUrl = (process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "").trim();

let localApiEnabled = false;
if (dbUrl) {
  const client = new Client({ connectionString: dbUrl, connectionTimeoutMillis: 12_000 });
  try {
    await client.connect();
    const t = await client.query(
      "select to_regclass('public.councils') as c, (select count(*)::int from councils) as n",
    );
    await client.end();
    if (t.rows[0]?.c != null) {
      localApiEnabled = true;
    }
  } catch {
    try {
      await client.end();
    } catch {
      /* ignore */
    }
  }
}

describe.skipIf(!localApiEnabled)("local councils API (schema includes councils)", () => {
  let app: import("express").Express;

  beforeAll(async () => {
    const { default: expressApp } = await import("../app");
    app = expressApp;
  });

  it("GET /api/local/councils returns list", async () => {
    const res = await request(app).get("/api/local/councils");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.councils)).toBe(true);
  });

  it("GET /api/local/councils/:slug 404 for unknown slug", async () => {
    const res = await request(app).get("/api/local/councils/__no_such_council_slug__");
    expect(res.status).toBe(404);
  });

  it("GET /api/local/planning returns applications list", async () => {
    const res = await request(app).get("/api/local/planning");
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("applications");
    expect(Array.isArray(res.body.applications)).toBe(true);
  });
});
