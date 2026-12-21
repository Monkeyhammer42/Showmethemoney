/**
 * What the site holds, per source: how many records, the earliest and latest record dates, and when
 * the source was last updated. Plus the page counts, and what is not included yet (worked out from
 * the data where it can be, so the list stays true).
 */
import { db } from "../index";
import { sql } from "drizzle-orm";
import { getDataFreshness, groupForSource } from "./import-log";

export type CoverageSource = {
  name: string;
  /** What the records are, in a few words. */
  holds: string;
  records: number;
  earliest: string | null;
  /** Latest record dated today or earlier. */
  latest: string | null;
  /** Records the source dates after today (usually a typing slip in the source); not counted in `latest`. */
  futureDated: number;
  lastUpdated: string | null;
  url: string | null;
};

export type Coverage = {
  sources: CoverageSource[];
  pages: { people: number; organisations: number; individualDonors: number; appgs: number };
  notIncluded: { name: string; why: string }[];
};

const HOLDS: [RegExp, string][] = [
  [/electoral commission/i, "Donations and loans to parties and politicians"],
  [/members' financial interests/i, "MPs' declared interests (current register)"],
  [/house of lords/i, "Peers' declared interests (current members)"],
  [/scottish parliament/i, "MSPs' declared interests (current members)"],
  [/northern ireland assembly/i, "MLAs' declared interests"],
  [/ministers' gifts/i, "Ministers' gifts, hospitality and meetings, by department"],
  [/list of ministers' interests/i, "Ministers' declared interests"],
  [/business appointment/i, "Advice to former ministers on new jobs"],
  [/contracts finder/i, "Contract awards to companies that already have a page here"],
  [/all-party|appg/i, "APPG officers and support"],
  [/companies house/i, "Company officers and owners"],
];

const day = (v: unknown): string | null => {
  if (v == null) return null;
  const d = v instanceof Date ? v : new Date(String(v).length === 10 ? `${v}T00:00:00Z` : String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
};
const iso = (v: unknown): string | null => {
  if (v == null) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

async function count(q: ReturnType<typeof sql>): Promise<number> {
  try {
    return Number(((await db.execute(q)).rows[0] as { n?: unknown } | undefined)?.n ?? 0);
  } catch {
    return 0;
  }
}

async function stepFinished(step: string): Promise<string | null> {
  try {
    const r = (await db.execute(sql`select max(finished_at) at from import_log where status = 'completed' and step = ${step}`)).rows[0] as { at?: unknown } | undefined;
    return iso(r?.at);
  } catch {
    return null;
  }
}

let cache: { at: number; data: Coverage } | null = null;

export async function getCoverage(): Promise<Coverage> {
  if (cache && Date.now() - cache.at < 10 * 60 * 1000) return cache.data;
  const freshness = new Map((await getDataFreshness()).map((f) => [f.group, f.lastUpdated]));

  const rows = (await db.execute(sql`
    select s.name, min(s.source_type::text) source_type, min(s.url) url, max(coalesce(s.last_success_at, s.retrieved_at)) fetched,
      count(r.id)::int n, min(r.date) earliest, max(r.date) filter (where r.date <= now()) latest, count(*) filter (where r.date > now())::int future
    from sources s left join records r on r.source_id = s.id and r.is_active
    group by s.name
    having count(r.id) > 0
    order by count(r.id) desc`)).rows as { name: string; source_type: string; url: string | null; fetched: unknown; n: number; earliest: unknown; latest: unknown; future: number }[];

  const sources: CoverageSource[] = rows.map((r) => {
    const g = groupForSource(r.source_type, r.name);
    return {
      name: r.name,
      holds: HOLDS.find(([re]) => re.test(r.name))?.[1] ?? "Records",
      records: Number(r.n),
      earliest: day(r.earliest),
      latest: day(r.latest),
      futureDated: Number(r.future ?? 0),
      lastUpdated: (g && freshness.get(g)) || iso(r.fetched),
      url: r.url,
    };
  });

  // Data held outside the records table.
  const extra: { name: string; holds: string; q: ReturnType<typeof sql>; step: string; url: string | null; note?: string }[] = [
    {
      name: "Archived Commons register (mySociety, CC BY 4.0)",
      holds: "Older MPs' register entries, by the date first seen",
      q: sql`select count(*)::int n, min(first_seen) earliest, max(first_seen) latest from archived_interests`,
      step: "archived-interests",
      url: "https://www.theyworkforyou.com/",
    },
    {
      name: "House of Commons votes (divisions)",
      holds: "How MPs voted",
      q: sql`select count(*)::int n, min(date) earliest, max(date) latest from commons_divisions`,
      step: "commons-votes",
      url: "https://commonsvotes.digiminster.com/",
    },
    {
      name: "Hansard (spoken words)",
      holds: "MPs' spoken words naming organisations they have records with",
      q: sql`select count(*)::int n, min(sitting_date) earliest, max(sitting_date) latest from speech_mentions`,
      step: "parliament-speeches",
      url: "https://hansard.parliament.uk/",
    },
    {
      name: "MPs' second jobs (Register of Members' Financial Interests)",
      holds: "Payments, hours and dates for MPs' paid work",
      q: sql`select count(*)::int n, min(coalesce(received_date, start_date, registration_date)) earliest, max(coalesce(received_date, start_date, registration_date)) latest from second_job_payments`,
      step: "second-jobs",
      url: "https://interests.parliament.uk/",
    },
  ];
  for (const e of extra) {
    try {
      const r = (await db.execute(e.q)).rows[0] as { n: number; earliest: unknown; latest: unknown };
      if (!Number(r?.n)) continue;
      sources.push({ name: e.name, holds: e.holds, records: Number(r.n), earliest: day(r.earliest), latest: day(r.latest), futureDated: 0, lastUpdated: await stepFinished(e.step), url: e.url });
    } catch {
      // table not created yet
    }
  }

  const pages = {
    people: await count(sql`select count(*) n from people p where not exists (select 1 from person_combines c where c.merged_id = p.id and c.undone_at is null)`),
    organisations: await count(sql`select count(*) n from organisations o where not exists (select 1 from organisation_combines c where c.merged_id = o.id and c.undone_at is null)`),
    individualDonors: await count(
      sql`select count(*) n from organisations o where o.org_type ilike 'individual%' and not exists (select 1 from organisation_combines c where c.merged_id = o.id and c.undone_at is null)`,
    ),
    appgs: await count(sql`select count(*) n from appgs`),
  };

  const councillors = await count(sql`select count(*) n from council_memberships`);
  const planning = await count(sql`select count(*) n from planning_applications`);
  const lords = sources.find((s) => /house of lords/i.test(s.name));
  const notIncluded: Coverage["notIncluded"] = [
    {
      name: "Register of consultant lobbyists",
      why: "Not imported yet. The register lists lobbying firms and their clients each quarter; it is not on this site.",
    },
    {
      name: "Contracts not published on Contracts Finder, and contracts to companies without a page here",
      why: "Contract awards are only shown where Contracts Finder publishes them and the supplier already has a page here (for example as a donor). Many Covid-era direct awards were published late or not on Contracts Finder, so they may be missing.",
    },
    {
      name: "Older Lords, Scottish Parliament and Northern Ireland registers",
      why: `Only the current registers are held for these${lords?.earliest ? ` (the Lords entries held start ${lords.earliest.slice(0, 4)})` : ""}. Older Commons register entries are included from the archived register.`,
    },
    {
      name: "Senedd (Welsh Parliament) register",
      why: "Not imported yet.",
    },
  ];
  if (!councillors) notIncluded.push({ name: "Local councillors", why: "Not imported yet. No councillor records are held." });
  if (!planning) notIncluded.push({ name: "Planning applications", why: "Not imported yet. No planning records are held." });

  const data = { sources, pages, notIncluded };
  cache = { at: Date.now(), data };
  return data;
}
