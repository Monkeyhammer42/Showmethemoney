/**
 * Bootstrap a dedicated test database: schema push + stress seed (full matrix).
 * Requires TEST_DATABASE_URL (Postgres connection string).
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");

const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl || !testUrl.trim()) {
  console.error("testBootstrapStress: TEST_DATABASE_URL is not set.");
  console.error("  Linux/macOS/Replit: export TEST_DATABASE_URL='postgresql://user:pass@host:5432/dbname'");
  console.error("  Then: pnpm test:bootstrap:stress");
  process.exit(1);
}

const env = {
  ...process.env,
  DATABASE_URL: testUrl,
} as NodeJS.ProcessEnv;

function run(label: string, command: string, args: string[], extraEnv: Record<string, string> = {}) {
  console.log(`\n==> ${label}\n`);
  const merged = { ...env, ...extraEnv };
  const r = spawnSync(command, args, {
    cwd: repoRoot,
    env: merged,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (r.status !== 0) {
    console.error(`testBootstrapStress: "${label}" failed with exit ${r.status ?? "unknown"}`);
    process.exit(r.status ?? 1);
  }
}

run("drizzle-kit push (@workspace/db)", "pnpm", ["--filter", "@workspace/db", "push"]);
run("seed SEED_PROFILE=stress", "pnpm", ["--filter", "@workspace/scripts", "run", "seed"], {
  SEED_PROFILE: "stress",
});

console.log("\ntestBootstrapStress: done.\n");
