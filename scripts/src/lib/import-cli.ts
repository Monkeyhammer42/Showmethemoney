/** Shared CLI flags for importers (scripts run via tsx). */
export function parseImportCli(argv: string[]): {
  dryRun: boolean;
  since: Date | null;
} {
  const dryRun = argv.includes("--dry-run");
  const sinceIdx = argv.findIndex((a) => a === "--since" || a.startsWith("--since="));
  let since: Date | null = null;
  if (sinceIdx >= 0) {
    const raw = argv[sinceIdx].includes("=")
      ? argv[sinceIdx].split("=", 2)[1]
      : argv[sinceIdx + 1];
    if (raw) {
      const d = new Date(raw);
      if (!Number.isNaN(d.getTime())) since = d;
    }
  }
  return { dryRun, since };
}
