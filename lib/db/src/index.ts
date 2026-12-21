import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";
import { loadEnvFromNearestFile } from "./load-env";

loadEnvFromNearestFile();

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // Fail fast when DB host/network is unreachable instead of hanging silently.
  connectionTimeoutMillis: Number(process.env.DB_CONNECTION_TIMEOUT_MS ?? 10000),
});
// Hosted databases (e.g. Neon) close idle connections. Without this listener, Node treats
// that as an unhandled error and the whole site crashes. The pool reconnects on next use.
pool.on("error", (err) => {
  console.warn("[db] idle connection closed by the database:", err.message);
});
export const db = drizzle(pool, { schema });

export * from "./schema";
export { ensureNewTables } from "./ensureTables";
export { calendarDate, dayString } from "./calendarDate";
