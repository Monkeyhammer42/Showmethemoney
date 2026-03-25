import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

export type RmfiContract = {
  schemaVersion: number;
  source: string;
  expectedFields?: string[];
  requiredFields?: string[];
  parser: string;
};

export function loadRmfiContract(): RmfiContract {
  const path = join(__dirname, "../../contracts/rmfi.json");
  return JSON.parse(readFileSync(path, "utf8")) as RmfiContract;
}

/** Returns missing required keys for a parsed Parliament interest object. */
export function validateRmfiInterestShape(
  obj: Record<string, unknown>,
  contract: RmfiContract,
): string[] {
  const req = contract.requiredFields ?? [];
  const missing: string[] = [];
  for (const k of req) {
    if (obj[k] === undefined || obj[k] === null) missing.push(k);
  }
  return missing;
}
