import { spawn } from "node:child_process";

const STEPS = [
  { id: "ec", script: "import:reprocess:ec" },
  { id: "rmfi", script: "import:reprocess:rmfi" },
  { id: "appg", script: "import:reprocess:appg" },
];

function runScript(script: string): Promise<void> {
  const pkgMgr = process.env.PACKAGE_MANAGER ?? "pnpm";
  const args = ["run", script];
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
  const only = process.env.REPROCESS_ONLY?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
  const selected = STEPS.filter((s) => (only.length ? only.includes(s.id) : true));

  console.log("Raw reprocess orchestrator");
  console.log("=========================");
  console.log(`Steps: ${selected.map((s) => s.id).join(", ")}`);

  for (const step of selected) {
    console.log(`\n[run] ${step.id} -> ${step.script}`);
    await runScript(step.script);
    console.log(`[ok ] ${step.id}`);
  }
}

main().catch((err) => {
  console.error("Reprocess failed:", err);
  process.exit(1);
});

