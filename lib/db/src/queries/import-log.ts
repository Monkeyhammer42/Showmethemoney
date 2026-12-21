import { db } from "../index";
import { sql } from "drizzle-orm";

/** Public-facing names for each import step. Steps not listed here are not shown publicly. */
export const IMPORT_STEP_LABELS: Record<string, { label: string; group: string }> = {
  "parliament-members": { label: "UK Parliament — Members", group: "parliament" },
  "parliament-roles": { label: "UK Parliament — posts and committees", group: "parliament" },
  rmfi: { label: "Register of Members' Financial Interests", group: "rmfi" },
  appg: { label: "Register of All-Party Parliamentary Groups", group: "appg" },
  "electoral-commission": { label: "Electoral Commission — donations", group: "electoral_commission" },
  "companies-house": { label: "Companies House", group: "companies_house" },
  "lords-interests": { label: "House of Lords Register of Interests", group: "lords" },
  "ni-assembly": { label: "Northern Ireland Assembly register", group: "ni_assembly" },
  "scottish-parliament": { label: "Scottish Parliament register", group: "scottish_parliament" },
  "ministers-interests": { label: "List of Ministers' Interests", group: "ministers" },
  "ministers-transparency": { label: "Ministers' gifts, hospitality and meetings", group: "ministers" },
  "business-appointments": { label: "Business appointment advice (former ministers)", group: "business_appointments" },
  contracts: { label: "Contracts Finder — contract awards", group: "contracts" },
};

/** Fallback when the import log is empty: sources.source_type → group. */
const SOURCE_TYPE_GROUP: Record<string, string> = {
  parliamentary_record: "parliament",
  appg_register: "appg",
  electoral_commission: "electoral_commission",
  companies_house: "companies_house",
};

/** Several registers share a source type, so these are told apart by the source's name. */
export function groupForSource(sourceType: string, name: string): string | undefined {
  if (/members' financial interests/i.test(name)) return "rmfi";
  if (/house of lords/i.test(name)) return "lords";
  if (/northern ireland assembly/i.test(name)) return "ni_assembly";
  if (/scottish parliament/i.test(name)) return "scottish_parliament";
  if (/ministers' interests|ministers' gifts/i.test(name)) return "ministers";
  if (/business appointment/i.test(name)) return "business_appointments";
  if (/contracts finder/i.test(name)) return "contracts";
  return SOURCE_TYPE_GROUP[sourceType];
}

const GROUP_LABELS: Record<string, string> = {
  parliament: "UK Parliament",
  rmfi: "Register of Members' Financial Interests",
  appg: "Register of All-Party Parliamentary Groups",
  electoral_commission: "Electoral Commission",
  companies_house: "Companies House",
  lords: "House of Lords Register of Interests",
  ni_assembly: "Northern Ireland Assembly register",
  scottish_parliament: "Scottish Parliament register",
  ministers: "Ministers' interests, gifts, hospitality and meetings",
  business_appointments: "Business appointment advice",
  contracts: "Contract awards",
};

export type DataFreshnessItem = {
  group: string;
  label: string;
  /** ISO time the source was last fetched successfully, or null if never. */
  lastUpdated: string | null;
};

function iso(v: unknown): string | null {
  if (v == null) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** When each public source was last fetched successfully. */
export async function getDataFreshness(): Promise<DataFreshnessItem[]> {
  const latest = new Map<string, string>();
  const bump = (group: string, when: string | null) => {
    if (!when) return;
    const cur = latest.get(group);
    if (!cur || when > cur) latest.set(group, when);
  };

  try {
    const res = await db.execute(sql`
      select step, max(finished_at) as finished_at
        from import_log where status = 'completed' group by step`);
    for (const r of res.rows as { step: string; finished_at: unknown }[]) {
      const meta = IMPORT_STEP_LABELS[r.step];
      if (meta) bump(meta.group, iso(r.finished_at));
    }
  } catch {
    // import_log table not created yet — fall through to the sources table.
  }

  const src = await db.execute(sql`
    select source_type::text as source_type, name, max(coalesce(last_success_at, retrieved_at)) as at
      from sources group by source_type, name`);
  for (const r of src.rows as { source_type: string; name: string; at: unknown }[]) {
    const g = groupForSource(r.source_type, r.name ?? "");
    if (g) bump(g, iso(r.at));
  }

  return Object.keys(GROUP_LABELS).map((group) => ({
    group,
    label: GROUP_LABELS[group],
    lastUpdated: latest.get(group) ?? null,
  }));
}

export type ImportLogEntry = {
  id: number;
  step: string;
  stepLabel: string;
  status: string;
  startedAt: string | null;
  finishedAt: string | null;
  durationMinutes: number | null;
  recordsAdded: number | null;
  peopleAdded: number | null;
  organisationsAdded: number | null;
  rolesAdded: number | null;
  message: string | null;
  trigger: string | null;
};

function diff(a: unknown, b: unknown): number | null {
  if (a == null || b == null) return null;
  return Number(b) - Number(a);
}

/** Admin: the latest import runs plus a per-step summary. */
export async function getImportStatus(limit = 60): Promise<{
  tableReady: boolean;
  steps: Array<{ step: string; stepLabel: string; lastRun: ImportLogEntry | null; lastSuccessAt: string | null }>;
  recent: ImportLogEntry[];
  recentRowErrors: Array<{ runId: number; message: string; count: number }>;
}> {
  let rows: Record<string, unknown>[] = [];
  let tableReady = true;
  try {
    const res = await db.execute(sql`select * from import_log order by started_at desc limit ${limit}`);
    rows = res.rows as Record<string, unknown>[];
  } catch {
    tableReady = false;
  }

  const toEntry = (r: Record<string, unknown>): ImportLogEntry => {
    const started = iso(r.started_at);
    const finished = iso(r.finished_at);
    return {
      id: Number(r.id),
      step: String(r.step),
      stepLabel: IMPORT_STEP_LABELS[String(r.step)]?.label ?? String(r.step),
      status: String(r.status),
      startedAt: started,
      finishedAt: finished,
      durationMinutes:
        started && finished ? Math.round((new Date(finished).getTime() - new Date(started).getTime()) / 60000) : null,
      recordsAdded: diff(r.records_before, r.records_after),
      peopleAdded: diff(r.people_before, r.people_after),
      organisationsAdded: diff(r.organisations_before, r.organisations_after),
      rolesAdded: diff(r.roles_before, r.roles_after),
      message: (r.message as string | null) ?? null,
      trigger: (r.trigger as string | null) ?? null,
    };
  };
  const recent = rows.map(toEntry);

  const steps = Object.keys(IMPORT_STEP_LABELS).map((step) => {
    const forStep = recent.filter((e) => e.step === step);
    return {
      step,
      stepLabel: IMPORT_STEP_LABELS[step].label,
      lastRun: forStep[0] ?? null,
      lastSuccessAt: forStep.find((e) => e.status === "completed")?.finishedAt ?? null,
    };
  });

  // Row-level failures from the most recent ingestion runs (e.g. "Missing recipient or donor name").
  let recentRowErrors: Array<{ runId: number; message: string; count: number }> = [];
  try {
    const res = await db.execute(sql`
      select run_id, coalesce(error_message, 'Unknown error') as message, count(*)::int as count
        from ingestion_run_items
       where status = 'failed'
         and run_id in (select id from ingestion_runs order by id desc limit 10)
       group by run_id, error_message
       order by run_id desc, count desc
       limit 30`);
    recentRowErrors = (res.rows as { run_id: number; message: string; count: number }[]).map((r) => ({
      runId: Number(r.run_id),
      message: r.message,
      count: Number(r.count),
    }));
  } catch {
    recentRowErrors = [];
  }

  return { tableReady, steps, recent, recentRowErrors };
}
