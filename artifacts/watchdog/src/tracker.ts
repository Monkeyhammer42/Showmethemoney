/**
 * Reads from the tracker and GitHub. Nothing read here is saved: the build only uses it to check that
 * sources exist and whether the tracker is ready.
 */
import { site } from "../site.config.ts";

/** The tracker web page for a source path (the page readers click through to). */
export function trackerPage(path: string): string {
  const [kind, rest] = [path.split("/")[0], path.split("/").slice(1).join("/")];
  const page = kind === "people" ? `person/${rest}` : kind === "organisations" ? `organisation/${rest}` : path;
  return `${site.trackerUrl}/${page}`;
}

/** The tracker API address that answers 200 when a source path exists. */
function trackerApi(path: string): string {
  return path.startsWith("cross-checks/") ? `${site.trackerUrl}/api/${path}/count` : `${site.trackerUrl}/api/${path}`;
}

async function get(url: string, timeoutMs = 60_000): Promise<Response> {
  return fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { "user-agent": "watchdog-site-build" } });
}

/** Check that each tracker source exists. Returns the paths that don't, and those that couldn't be checked. */
export async function checkTrackerSources(paths: string[]): Promise<{ missing: string[]; unchecked: string[] }> {
  const missing: string[] = [];
  const unchecked: string[] = [];
  // The tracker can take a minute to wake up; one request first, then the rest a few at a time.
  const list = [...new Set(paths)];
  const one = async (p: string) => {
    try {
      const r = await get(trackerApi(p));
      if (r.status === 404) missing.push(p);
      else if (!r.ok) unchecked.push(p);
    } catch {
      unchecked.push(p);
    }
  };
  if (list.length) await one(list[0]!);
  for (let i = 1; i < list.length; i += 4) await Promise.all(list.slice(i, i + 4).map(one));
  return { missing, unchecked };
}

/** UK bank holidays (England and Wales) from gov.uk. */
export async function bankHolidays(): Promise<Set<string>> {
  const r = await get("https://www.gov.uk/bank-holidays.json");
  if (!r.ok) throw new Error(`gov.uk bank holidays answered ${r.status}`);
  const j = (await r.json()) as Record<string, { events: { date: string }[] }>;
  return new Set(j["england-and-wales"]!.events.map((e) => e.date));
}

export type Readiness = { label: string; ok: boolean | null; detail: string }[];

/**
 * Is the tracker ready for this site to go live? Three checks:
 * the fixes are merged, the nightly tidy has applied them to the live data, and the coverage page is up.
 */
export async function trackerReadiness(): Promise<Readiness> {
  const out: Readiness = [];
  const gh = `https://api.github.com/repos/${site.trackerRepo}`;
  try {
    const r = await get(`${gh}/compare/${site.trackerFixesCommit}...master`);
    const j = (await r.json()) as { status?: string };
    const ok = r.ok && (j.status === "ahead" || j.status === "identical");
    out.push({ label: "Data fixes merged (dates one day out, duplicate donors, coverage page)", ok, detail: ok ? `commit ${site.trackerFixesCommit} is on master` : `commit ${site.trackerFixesCommit} is not on master` });
  } catch (e) {
    out.push({ label: "Data fixes merged", ok: null, detail: `couldn't check GitHub: ${(e as Error).message}` });
  }
  try {
    const r = await get(`${gh}/actions/workflows/nightly-tidy.yml/runs?status=success&per_page=1`);
    const j = (await r.json()) as { total_count?: number; workflow_runs?: { created_at: string }[] };
    const ok = r.ok && (j.total_count ?? 0) > 0;
    out.push({
      label: "Fixes applied to the live data (nightly tidy run finished)",
      ok,
      detail: ok ? `last successful run ${j.workflow_runs?.[0]?.created_at.slice(0, 10)}` : "no successful nightly tidy run yet",
    });
  } catch (e) {
    out.push({ label: "Fixes applied to the live data", ok: null, detail: `couldn't check GitHub: ${(e as Error).message}` });
  }
  try {
    const r = await get(`${site.trackerUrl}/api/coverage`);
    out.push({ label: "Tracker coverage page live", ok: r.ok, detail: r.ok ? "/coverage answers" : `answered ${r.status}` });
  } catch (e) {
    out.push({ label: "Tracker coverage page live", ok: null, detail: `couldn't reach the tracker: ${(e as Error).message}` });
  }
  return out;
}
