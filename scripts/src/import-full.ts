import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";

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
  const selectedSteps = steps.filter((s) => (only.length ? only.includes(s.id) : true)).filter((s) => !skip.has(s.id));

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

  for (const step of selectedSteps) {
    if (state.completedSteps.includes(step.id)) {
      console.log(`\n[skip] ${step.id} (already completed)`);
      continue;
    }
    console.log(`\n[run] ${step.id} -> ${step.script}`);
    if (step.notes) console.log(`      ${step.notes}`);
    try {
      await runScript(step.script);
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
      console.error(`[err] ${step.id}:`, err instanceof Error ? err.message : err);
      if (step.required !== false) {
        process.exitCode = 1;
        return;
      }
      console.warn(`[warn] optional step failed, continuing: ${step.id}`);
    }
  }

  console.log("\nFull import complete.");
  console.log("Run `pnpm --filter @workspace/scripts import:report` for validation.");
  console.log("Run `pnpm --filter @workspace/scripts import:assessment` to export uncategorised / failed rows (JSONL).");
}

main().catch((err) => {
  console.error("Fatal full import error:", err);
  process.exit(1);
});

