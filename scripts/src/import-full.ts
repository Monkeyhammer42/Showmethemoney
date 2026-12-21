import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pool } from "@workspace/db";

type Step = {
  id: string;
  script: string;
  required?: boolean;
  notes?: string;
};

type State = {
  startedAt: string;
  updatedAt: string;
  completedSteps: string[];
  failedStep?: string;
};

const baseSteps: Step[] = [
  { id: "parliament-members", script: "import:parliament-members", required: true, notes: "Sync people + parliament_member_id" },
  { id: "parliament-roles", script: "import:parliament-roles", required: false, notes: "Posts, committees, party + House memberships (Role entity)" },
  { id: "rmfi", script: "import:rmfi", required: true, notes: "Register of Members' Financial Interests + travel" },
  { id: "appg", script: "import:appg", required: true, notes: "APPG officers/support" },
  { id: "electoral-commission", script: "import:ec", required: true, notes: "Electoral Commission donations" },
  { id: "companies-house", script: "import:companies-house", required: false, notes: "Company profiles, officers, PSCs (needs COMPANIES_HOUSE_API_KEY)" },
  { id: "lords-interests", script: "import:lords-interests", required: false, notes: "House of Lords Register of Interests (current members)" },
  { id: "ni-assembly", script: "import:ni-assembly", required: false, notes: "Northern Ireland Assembly register" },
  { id: "scottish-parliament", script: "import:scottish-parliament", required: false, notes: "Scottish Parliament register (current MSPs)" },
  { id: "ministers-interests", script: "import:ministers-interests", required: false, notes: "List of Ministers' Interests (GOV.UK)" },
  { id: "ministers-transparency", script: "import:ministers-transparency", required: false, notes: "Ministers' gifts, hospitality and meetings (GOV.UK)" },
  { id: "business-appointments", script: "import:business-appointments", required: false, notes: "Business appointment advice to former ministers (GOV.UK)" },
  { id: "contracts", script: "import:contracts", required: false, notes: "Contract awards to companies already on the site (Contracts Finder)" },
  { id: "second-jobs", script: "import:second-jobs", required: false, notes: "MPs' second jobs: payments, hours and dates (Register of Members' Financial Interests)" },
  { id: "archived-interests", script: "import:archived-interests", required: false, notes: "Older Commons register entries, 2000 onwards (mySociety all-time register, CC BY 4.0)" },
  { id: "commons-votes", script: "import:commons-votes", required: false, notes: "House of Commons votes (divisions) since VOTES_FROM, default 2024-07-04" },
  { id: "parliament-speeches", script: "import:parliament-speeches", required: false, notes: "Hansard: MPs' spoken words naming organisations they have records with" },
  { id: "fix-dates", script: "fix-dates", required: false, notes: "Check every stored date against its source row; set any that differ to the calendar day the source gives" },
  { id: "combine-organisations", script: "combine-organisations", required: false, notes: "Combine pages for the same body: same Companies House number (verified) or same name, bodies only (inferred)" },
  { id: "check-duplicates", script: "check-duplicates", required: false, notes: "Look up possible duplicate people and bodies in official records; combine only pairs the records agree on, with reasons" },
  { id: "compact-storage", script: "compact-storage", required: false, notes: "Drop record copies that record no change; slim stored source rows (no values lost)" },
  { id: "local-councils", script: "import:local-councils", required: false, notes: "Local councils baseline" },
  { id: "local-members", script: "import:local-members", required: false, notes: "Local membership links" },
  { id: "local-planning-api", script: "import:local-planning-api", required: false, notes: "Planning applications via API" },
];

const spatialPlanningStep: Step = {
  id: "local-planning-spatial",
  script: "import:local-planning",
  required: false,
  notes: "Planning applications via spatial crawl (heavy; use FULL_IMPORT_INCLUDE_SPATIAL_PLANNING=true)",
};

function buildSteps(): Step[] {
  const includeSpatial =
    (process.env.FULL_IMPORT_INCLUDE_SPATIAL_PLANNING ?? "false").toLowerCase() === "true";
  if (!includeSpatial) return [...baseSteps];
  return [...baseSteps, spatialPlanningStep];
}

const stateFile = resolve(process.cwd(), ".cache", "full-import-state.json");

function readState(): State | null {
  if (!existsSync(stateFile)) return null;
  try {
    return JSON.parse(readFileSync(stateFile, "utf8")) as State;
  } catch {
    return null;
  }
}

function writeState(next: State) {
  mkdirSync(dirname(stateFile), { recursive: true });
  writeFileSync(stateFile, JSON.stringify(next, null, 2));
}

type Counts = { records: number; people: number; organisations: number; roles: number };

/** Row counts used to show "added N" on the admin Imports page. Never throws. */
async function countRows(): Promise<Counts | null> {
  try {
    const r = await pool.query(
      `select (select count(*) from records)::int as records,
              (select count(*) from people)::int as people,
              (select count(*) from organisations)::int as organisations,
              (select count(*) from person_roles)::int as roles`,
    );
    return r.rows[0] as Counts;
  } catch {
    return null;
  }
}

const trigger = process.env.GITHUB_ACTIONS === "true" ? "github-actions" : process.env.IMPORT_TRIGGER || "local";

/** Writes to import_log. Logging must never stop an import, so errors are only printed. */
async function logStart(step: string, before: Counts | null): Promise<number | null> {
  try {
    const r = await pool.query(
      `insert into import_log (step, status, records_before, people_before, organisations_before, roles_before, trigger)
       values ($1, 'running', $2, $3, $4, $5, $6) returning id`,
      [step, before?.records ?? null, before?.people ?? null, before?.organisations ?? null, before?.roles ?? null, trigger],
    );
    return r.rows[0]?.id ?? null;
  } catch (err) {
    console.warn(`[log] could not write import_log (run \`pnpm db:push\` first?):`, err instanceof Error ? err.message : err);
    return null;
  }
}

async function logFinish(id: number | null, status: "completed" | "failed", message?: string): Promise<void> {
  if (id == null) return;
  const after = await countRows();
  try {
    await pool.query(
      `update import_log set status = $2, finished_at = now(), records_after = $3, people_after = $4,
              organisations_after = $5, roles_after = $6, message = $7 where id = $1`,
      [id, status, after?.records ?? null, after?.people ?? null, after?.organisations ?? null, after?.roles ?? null, message ?? null],
    );
  } catch (err) {
    console.warn(`[log] could not update import_log:`, err instanceof Error ? err.message : err);
  }
}

function runScript(script: string): Promise<void> {
  const pkgMgr = process.env.PACKAGE_MANAGER ?? "pnpm";
  const args = pkgMgr === "npm" ? ["run", script] : ["run", script];
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(pkgMgr, args, {
      stdio: "inherit",
      shell: process.platform === "win32",
      env: process.env,
    });
    child.on("exit", (code) => {
      if (code === 0) resolvePromise();
      else rejectPromise(new Error(`${pkgMgr} ${args.join(" ")} failed with exit code ${code ?? -1}`));
    });
    child.on("error", rejectPromise);
  });
}

async function main() {
  const resume = (process.env.FULL_IMPORT_RESUME ?? "true").toLowerCase() !== "false";
  const only = process.env.FULL_IMPORT_ONLY?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
  const skip = new Set(
    (process.env.FULL_IMPORT_SKIP ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );

  const existing = resume ? readState() : null;
  const initial: State = existing ?? {
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    completedSteps: [],
  };

  const steps = buildSteps();
  // Steps named on purpose ("only") run even if the regular weekly run skips them.
  const selectedSteps = only.length ? steps.filter((s) => only.includes(s.id)) : steps.filter((s) => !skip.has(s.id));

  console.log("Full import orchestrator");
  console.log("=======================");
  console.log(`State file: ${stateFile}`);
  console.log(`Resume: ${resume ? "on" : "off"}`);
  console.log(`Steps: ${selectedSteps.map((s) => s.id).join(", ")}`);
  if ((process.env.FULL_IMPORT_INCLUDE_SPATIAL_PLANNING ?? "false").toLowerCase() !== "true") {
    console.log(`Spatial planning: off (set FULL_IMPORT_INCLUDE_SPATIAL_PLANNING=true to append import:local-planning)`);
  }

  let state = initial;
  writeState(state);

  const failed: string[] = [];
  for (const step of selectedSteps) {
    if (state.completedSteps.includes(step.id)) {
      console.log(`\n[skip] ${step.id} (already completed)`);
      continue;
    }
    console.log(`\n[run] ${step.id} -> ${step.script}`);
    if (step.notes) console.log(`      ${step.notes}`);
    const logId = await logStart(step.id, await countRows());
    try {
      await runScript(step.script);
      await logFinish(logId, "completed");
      state = {
        ...state,
        updatedAt: new Date().toISOString(),
        completedSteps: [...state.completedSteps, step.id],
        failedStep: undefined,
      };
      writeState(state);
      console.log(`[ok ] ${step.id}`);
    } catch (err) {
      state = {
        ...state,
        updatedAt: new Date().toISOString(),
        failedStep: step.id,
      };
      writeState(state);
      await logFinish(logId, "failed", err instanceof Error ? err.message.slice(0, 500) : String(err).slice(0, 500));
      console.error(`[err] ${step.id}:`, err instanceof Error ? err.message : err);
      failed.push(step.id);
      if (step.required !== false) {
        process.exitCode = 1;
        return;
      }
      console.warn(`[warn] optional step failed, continuing: ${step.id}`);
    }
  }

  if (failed.length) {
    // The other steps still ran, but the run must not look successful: GitHub shows it as failed.
    console.error(`\n[failed] ${failed.length} step(s) failed: ${failed.join(", ")}`);
    if (process.env.GITHUB_ACTIONS === "true") console.log(`::error::Import steps failed: ${failed.join(", ")}`);
    process.exitCode = 1;
  }
  console.log("\nFull import complete.");
  console.log("Run `pnpm --filter @workspace/scripts import:report` for validation.");
  console.log("Run `pnpm --filter @workspace/scripts import:assessment` to export uncategorised / failed rows (JSONL).");
}

main()
  .catch((err) => {
    console.error("Fatal full import error:", err);
    process.exitCode = 1;
  })
  .finally(() => pool.end().catch(() => undefined));

