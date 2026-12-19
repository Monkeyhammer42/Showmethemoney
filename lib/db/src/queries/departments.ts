import { db } from "../index";
import { sql } from "drizzle-orm";

/**
 * Government departments, built from the ministers' transparency releases (meetings,
 * hospitality, gifts) and from Contracts Finder (contracts a department awarded).
 * The releases spell department names in many ways ("DBT", "Department for Business &
 * Trade: Ministers' Hospitality"), so each is matched to one standard name below.
 */
const DEPARTMENTS: { slug: string; name: string; aliases: string[] }[] = [
  { slug: "cabinet-office", name: "Cabinet Office", aliases: ["cabinet office", "co"] },
  { slug: "hm-treasury", name: "HM Treasury", aliases: ["hm treasury", "hmt", "treasury"] },
  { slug: "home-office", name: "Home Office", aliases: ["home office", "ho"] },
  { slug: "fcdo", name: "Foreign, Commonwealth and Development Office", aliases: ["fcdo", "foreign commonwealth and development office"] },
  { slug: "mod", name: "Ministry of Defence", aliases: ["mod", "ministry of defence"] },
  { slug: "moj", name: "Ministry of Justice", aliases: ["moj", "ministry of justice"] },
  { slug: "dbt", name: "Department for Business and Trade", aliases: ["dbt", "department for business and trade"] },
  { slug: "desnz", name: "Department for Energy Security and Net Zero", aliases: ["desnz", "department for energy security and net zero"] },
  { slug: "dsit", name: "Department for Science, Innovation and Technology", aliases: ["dsit", "department for science innovation and technology"] },
  { slug: "dfe", name: "Department for Education", aliases: ["dfe", "department for education"] },
  { slug: "dhsc", name: "Department of Health and Social Care", aliases: ["dhsc", "department of health and social care"] },
  { slug: "mhclg", name: "Ministry of Housing, Communities and Local Government", aliases: ["mhclg", "ministry of housing communities and local government"] },
  { slug: "dcms", name: "Department for Culture, Media and Sport", aliases: ["dcms", "department for culture media and sport"] },
  { slug: "dft", name: "Department for Transport", aliases: ["dft", "department for transport"] },
  { slug: "defra", name: "Department for Environment, Food and Rural Affairs", aliases: ["defra", "department for environment food and rural affairs"] },
  { slug: "dwp", name: "Department for Work and Pensions", aliases: ["dwp", "department for work and pensions"] },
  { slug: "nio", name: "Northern Ireland Office", aliases: ["nio", "northern ireland office"] },
  { slug: "scotland-office", name: "Scotland Office", aliases: ["scotland office", "office of the secretary of state for scotland"] },
  { slug: "wales-office", name: "Wales Office", aliases: ["wales office", "office of the secretary of state for wales"] },
  { slug: "ago", name: "Attorney General's Office", aliases: ["ago", "attorney general s office", "attorney generals office"] },
  { slug: "oag-scotland", name: "Office of the Advocate General for Scotland", aliases: ["oag", "office of the advocate general for scotland"] },
  { slug: "leader-commons-whips", name: "Leader of the House of Commons and Whips", aliases: ["leader of the house of commons and whips"] },
];

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const ALIAS = new Map<string, (typeof DEPARTMENTS)[number]>();
for (const d of DEPARTMENTS) for (const a of d.aliases) ALIAS.set(norm(a), d);

/** Standard department for a name as written in a release, or null when it is not one we know. */
export function matchDepartment(raw: string | null | undefined): { slug: string; name: string } | null {
  if (!raw) return null;
  let s = raw.split(":")[0];
  s = s.replace(/\s+ministerial\b.*$/i, "").replace(/\s+ministers?\b.*$/i, "");
  const n = norm(s);
  const hit = ALIAS.get(n);
  if (hit) return { slug: hit.slug, name: hit.name };
  // "Department for Business, Innovation, Science & Trade" and similar one-off spellings.
  if (/\bbusiness\b/.test(n) && /\btrade\b/.test(n)) return { slug: "dbt", name: "Department for Business and Trade" };
  return null;
}

export type DepartmentItem = {
  recordId: number;
  kind: "meeting" | "hospitality" | "gift" | "contract";
  date: string | null;
  minister: { name: string; slug: string } | null;
  organisation: { id: number; name: string; slug: string } | null;
  /** The other party as written in the release, when no organisation page is linked. */
  otherText: string | null;
  detail: string | null;
  amount: number | null;
  inferred: boolean;
};

type Cache = { at: number; items: Map<string, DepartmentItem[]> };
let cache: Cache | null = null;
const TTL = 10 * 60 * 1000;

function iso(d: unknown) {
  if (!d) return null;
  const x = d instanceof Date ? d : new Date(String(d));
  return Number.isNaN(x.getTime()) ? null : x.toISOString().slice(0, 10);
}

async function build(): Promise<Cache> {
  const items = new Map<string, DepartmentItem[]>();
  const push = (slug: string, it: DepartmentItem) => {
    if (!items.has(slug)) items.set(slug, []);
    items.get(slug)!.push(it);
  };

  const rows = await db.execute(sql`
    select r.id, r.record_type::text as record_type, r.title, r.date, r.amount, r.directness::text as directness,
           coalesce(i.description, r.summary) as text, i.interest_type,
           p.name as person_name, p.slug as person_slug, o.id as org_id, o.name as org_name, o.slug as org_slug
    from records r
    left join interest_details i on i.record_id = r.id
    left join people p on p.id = r.person_id
    left join organisations o on o.id = r.organisation_id
    where r.review_status in ('auto_ingested', 'human_checked', 'corrected')
      and coalesce(i.description, r.summary) like '%Department: %'`);
  for (const r of rows.rows as any[]) {
    const text = String(r.text ?? "");
    const dept = matchDepartment(/Department: ([^\n]+)/.exec(text)?.[1]);
    if (!dept) continue;
    const it = String(r.interest_type ?? r.record_type);
    const kind: DepartmentItem["kind"] = r.record_type === "meeting" ? "meeting" : /gift/i.test(it) ? "gift" : "hospitality";
    if (kind === "gift" && /given/i.test(it)) continue; // gifts a minister gave, not received
    const who = /^(?:Met|From\/to|Offered by): (.+)$/m.exec(text)?.[1] ?? String(r.title ?? "").split(" – ").slice(1).join(" – ");
    const detail = /^(?:Purpose|Gift|Type): (.+)$/m.exec(text)?.[1] ?? null;
    push(dept.slug, {
      recordId: Number(r.id),
      kind,
      date: iso(r.date),
      minister: r.person_name ? { name: r.person_name, slug: r.person_slug } : null,
      organisation: r.org_id ? { id: Number(r.org_id), name: r.org_name, slug: r.org_slug } : null,
      otherText: who || null,
      detail,
      amount: r.amount == null ? null : Number(r.amount),
      inferred: r.directness === "inferred",
    });
  }

  // Contracts: the buyer is the organisation that received the "contract" record's recipient side.
  const contracts = await db.execute(sql`
    select r.id, r.date, r.amount, r.title, b.name as buyer, o.id as org_id, o.name as org_name, o.slug as org_slug
    from records r
    join organisations b on b.id = r.recipient_organisation_id
    left join organisations o on o.id = r.organisation_id
    where r.record_type = 'contract' and r.review_status in ('auto_ingested', 'human_checked', 'corrected')`);
  for (const r of contracts.rows as any[]) {
    const dept = matchDepartment(r.buyer);
    if (!dept) continue;
    push(dept.slug, {
      recordId: Number(r.id),
      kind: "contract",
      date: iso(r.date),
      minister: null,
      organisation: r.org_id ? { id: Number(r.org_id), name: r.org_name, slug: r.org_slug } : null,
      otherText: null,
      detail: r.title ? String(r.title) : null,
      amount: r.amount == null ? null : Number(r.amount),
      inferred: false,
    });
  }
  for (const list of items.values()) list.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "") || b.recordId - a.recordId);
  return { at: Date.now(), items };
}

async function getCache() {
  if (!cache || Date.now() - cache.at > TTL) cache = await build();
  return cache;
}

/** Every department with records, A to Z, with how many of each kind. */
export async function listDepartments() {
  const c = await getCache();
  return DEPARTMENTS.filter((d) => c.items.has(d.slug))
    .map((d) => {
      const list = c.items.get(d.slug)!;
      const n = (k: DepartmentItem["kind"]) => list.filter((x) => x.kind === k).length;
      return { slug: d.slug, name: d.name, meetings: n("meeting"), hospitality: n("hospitality"), gifts: n("gift"), contracts: n("contract") };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** One department's records, newest first. */
export async function getDepartment(slug: string) {
  const d = DEPARTMENTS.find((x) => x.slug === slug);
  if (!d) return null;
  const c = await getCache();
  return { slug: d.slug, name: d.name, items: c.items.get(slug) ?? [] };
}

/** Every department's records, for the cross-checks. */
export async function getAllDepartmentItems() {
  const c = await getCache();
  return DEPARTMENTS.filter((d) => c.items.has(d.slug)).map((d) => ({ slug: d.slug, name: d.name, items: c.items.get(d.slug)! }));
}
