/**
 * Downloads a national councillor roster CSV to scripts/.cache/national-councillors.csv
 * so you can import from disk (avoids very long URLs on the command line).
 *
 *   NATIONAL_COUNCILLORS_CSV_URL="https://..." pnpm --filter @workspace/scripts fetch:national-councillors
 *   LOCAL_MEMBERS_CSV_PATH=scripts/.cache/national-councillors.csv pnpm --filter @workspace/scripts import:local-members
 *
 * On Windows PowerShell, use forward slashes or quote the path.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

const OUT_REL = join(".cache", "national-councillors.csv");

async function main() {
  const url = process.env.NATIONAL_COUNCILLORS_CSV_URL?.trim();
  if (!url) {
    console.error(
      "Set NATIONAL_COUNCILLORS_CSV_URL to a national CSV (e.g. Open Council Data UK yearly UK councillors export).",
    );
    process.exit(1);
  }

  const outPath = resolve(process.cwd(), OUT_REL);
  await mkdir(dirname(outPath), { recursive: true });

  console.log(`Fetching: ${url}`);
  const response = await fetch(url, {
    headers: {
      Accept: "text/csv, text/plain;q=0.9, */*;q=0.8",
      "User-Agent": "UK-Political-Influence-Tracker/1.0 (civic transparency research)",
    },
  });
  if (!response.ok) {
    throw new Error(`Download failed ${response.status}: ${response.statusText}`);
  }
  const text = await response.text();
  await writeFile(outPath, text, "utf8");
  console.log(`Wrote ${outPath} (${text.length} bytes)`);
  console.log(`Next: LOCAL_MEMBERS_CSV_PATH=${outPath} pnpm --filter @workspace/scripts import:local-members`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
