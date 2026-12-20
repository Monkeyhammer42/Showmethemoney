/**
 * Connections engine: every public link between people, organisations, APPGs and company officers,
 * held in memory so the explorer tree, the path finder and the picture can follow links any number
 * of steps without a database query per step.
 *
 * Where a link comes from:
 * - records (declarations, donations, travel): person–organisation, person–APPG, organisation–APPG,
 *   organisation–organisation (donor to recipient). Only public review statuses.
 * - Companies House officer lists: organisation–officer. The officer is identified by Companies
 *   House's own officer ID, so the same officer across companies is Companies House's link, not ours.
 * - Officer–person matches: an officer matched to an MP/peer. Inferred unless a person has checked it.
 *
 * Wording stays neutral ("linked to"); nothing here ranks or scores anything.
 */
import { db } from "../index";
import { sql } from "drizzle-orm";
import { notFolded, recordIdsCombinedByName, recordIdsCombinedIntoPeople } from "./combines";

export type NodeType = "person" | "organisation" | "appg" | "officer";

export type ConnectionNode = {
  key: string; // e.g. "person:12", "officer:AbCdEf"
  type: NodeType;
  id: string;
  name: string;
  slug: string | null;
  subtitle: string | null;
};

/**
 * One kind of link, with its direction relative to the node being viewed.
 * "out": the viewed node -> the linked node (e.g. the viewed company gave a donation to the linked MP).
 * "in": the linked node -> the viewed node. "none": the record has no direction (a meeting, a name in common).
 */
export type ConnectionFlow = {
  direction: "out" | "in" | "none";
  label: string;
  /** Words that go between the two names, e.g. "gave gifts or hospitality to". Null when there is no direction. */
  verb: string | null;
  count: number;
  amount: number | null;
};

export type ConnectionLink = {
  node: ConnectionNode;
  /** Which way each kind of link goes. */
  flows: ConnectionFlow[];
  /** Plain words for how they are linked, e.g. "Gift or hospitality", "Director". */
  how: string[];
  recordCount: number;
  amount: number | null;
  firstDate: string | null;
  lastDate: string | null;
  /** Up to 5 record ids, newest first, for "open record" links. */
  recordIds: number[];
  sources: string[];
  /** True when every record behind the link is inferred (e.g. a name-only match). */
  inferred: boolean;
  /** Other links the linked node has (excluding this one). */
  otherLinks: number;
  /** Keys of other nodes flagged as possible duplicates of the linked node (never merged). */
  possibleDuplicates: string[];
};

type Edge = {
  how: Set<string>;
  count: number;
  amount: number;
  hasAmount: boolean;
  first: string | null;
  last: string | null;
  ids: number[];
  sources: Set<string>;
  inferred: boolean;
  /** How many of the records behind the link are meetings matched to a page by name only. */
  meetingNameMatches: number;
  flows: Map<string, { direction: "out" | "in" | "none"; label: string; verb: string | null; count: number; amount: number; hasAmount: boolean }>;
};

type Graph = {
  nodes: Map<string, ConnectionNode>;
  adj: Map<string, Map<string, Edge>>;
  dups: Map<string, Set<string>>;
  /** Organisations the Electoral Commission labels as a political party (its own label, not ours). */
  parties: Set<string>;
  /** Folded-in organisation pages (by id and by slug) → the page they were folded into. */
  folded: Map<string, number>;
  /** The same for person pages combined by the duplicate checker. */
  foldedPeople: Map<string, number>;
  builtAt: number;
};

const TTL_MS = 10 * 60 * 1000;
let cache: Graph | null = null;
let building: Promise<Graph> | null = null;

const KIND_LABELS: Record<string, string> = {
  donation: "Donation",
  travel: "Travel paid for",
  appg_officer: "APPG officer",
  appg_support: "APPG support",
  contract: "Public contract",
  business_appointment: "Business appointment advice",
  meeting: "Ministerial meeting",
  "Donations and other support (including loans) for activities as an MP": "Donation or support (declared)",
  "Gifts, benefits and hospitality from UK sources": "Gift or hospitality",
  "Gifts and benefits from sources outside the UK": "Gift or hospitality (from outside the UK)",
  "Employment and earnings": "Employment or earnings",
  Shareholdings: "Shareholding",
  Miscellaneous: "Other declaration",
  "Visits outside the UK": "Travel paid for",
};

/**
 * Which way money, a gift, a stake or a role goes for each kind of record.
 * Fixed by what each register records; nothing is guessed from amounts or names.
 * Value: [verb, who it goes from]. "b" means it goes from the second side of the pair to the first.
 */
const FLOW: Record<string, [string, "a" | "b"]> = {
  // person (a) and organisation (b): the organisation gave to the person.
  donation: ["gave a donation to", "b"],
  "Donations and other support (including loans) for activities as an MP": ["gave donations or support to", "b"],
  "Gifts, benefits and hospitality from UK sources": ["gave gifts or hospitality to", "b"],
  "Gifts and benefits from sources outside the UK": ["gave gifts or benefits to", "b"],
  travel: ["paid for travel by", "b"],
  "Visits outside the UK": ["paid for travel by", "b"],
  "Employment and earnings": ["made payments to", "b"],
  "Ministerial hospitality": ["gave hospitality to", "b"],
  "Ministerial gift (received)": ["gave a gift to", "b"],
  "Ministerial gift (recieved)": ["gave a gift to", "b"],
  // person (a) and organisation (b): the person holds something in, or took a role at, the organisation.
  Shareholdings: ["holds or held shares in", "a"],
  business_appointment: ["was given advice about a role at", "a"],
};

function flowOf(kind: string, at: string, bt: string): [string, "a" | "b"] | null {
  if (at === "organisation" && bt === "organisation") {
    // Donations: donor (a) -> recipient (b). Contracts: a is the supplier, b the buyer, so the buyer awarded it.
    if (kind === "donation") return ["gave a donation to", "a"];
    if (kind === "contract") return ["awarded a contract to", "b"];
    return null;
  }
  // Organisation named with an APPG and no person: the APPG register lists the organisation as giving support.
  if (at === "organisation" && bt === "appg") return ["gave support to", "a"];
  // The APPG register lists the person as an officer of the group.
  if (at === "person" && bt === "appg" && kind === "appg_officer") return ["is listed as an officer of", "a"];
  if (at === "person" && bt === "organisation") return FLOW[kind] ?? null;
  return null;
}

function addFlow(e: Edge, direction: "out" | "in" | "none", lbl: string, verb: string | null, amt: number | null) {
  const k = `${direction}|${lbl}`;
  let f = e.flows.get(k);
  if (!f) e.flows.set(k, (f = { direction, label: lbl, verb, count: 0, amount: 0, hasAmount: false }));
  f.count++;
  if (amt != null && Number.isFinite(amt)) {
    f.amount += amt;
    f.hasAmount = true;
  }
}

function label(kind: string, appgLink: boolean, at = "person"): string {
  if (appgLink && kind.startsWith("appg_") && KIND_LABELS[kind]) return KIND_LABELS[kind];
  if (appgLink && at === "organisation") return KIND_LABELS[kind] ?? "APPG support";
  if (appgLink) return "APPG named on a declaration";
  return KIND_LABELS[kind] ?? kind.replace(/_/g, " ");
}

function iso(d: unknown): string | null {
  if (!d) return null;
  const x = d instanceof Date ? d : new Date(String(d));
  return Number.isNaN(x.getTime()) ? null : x.toISOString().slice(0, 10);
}

/** Adds to both directions of a pair. add() gets each side's Edge and whether that side is a. */
function addEdge(g: Graph, a: string, b: string, add: (e: Edge, isA: boolean) => void) {
  for (const [x, y] of [
    [a, b],
    [b, a],
  ]) {
    let m = g.adj.get(x);
    if (!m) g.adj.set(x, (m = new Map()));
    let e = m.get(y);
    if (!e) {
      e = { how: new Set(), count: 0, amount: 0, hasAmount: false, first: null, last: null, ids: [], sources: new Set(), inferred: true, meetingNameMatches: 0, flows: new Map() };
      m.set(y, e);
    }
    add(e, x === a);
  }
}

/** Parliament's party names → the party's name in the Electoral Commission register. A fixed list, checked by hand. */
const PARTY_PAGES: Record<string, string> = {
  Conservative: "Conservative and Unionist Party",
  Labour: "Labour Party",
  "Labour (Co-op)": "Labour Party",
  "Liberal Democrat": "Liberal Democrats",
  "Reform UK": "Reform UK",
  "Green Party": "Green Party",
  "Scottish National Party": "Scottish National Party (SNP)",
  "Plaid Cymru": "Plaid Cymru - The Party of Wales",
  "Democratic Unionist Party": "Democratic Unionist Party - D.U.P.",
  "Sinn Féin": "Sinn Féin",
  "Ulster Unionist Party": "Ulster Unionist Party",
  "Social Democratic & Labour Party": "SDLP (Social Democratic & Labour Party)",
  "Social Democratic and Labour Party": "SDLP (Social Democratic & Labour Party)",
  "Alliance Party": "Alliance - Alliance Party of Northern Ireland",
  Alliance: "Alliance - Alliance Party of Northern Ireland",
  "Traditional Unionist Voice": "Traditional Unionist Voice - TUV",
  "Your Party": "Your Party",
  "Workers Party of Britain": "Workers Party of Britain",
};

async function buildGraph(): Promise<Graph> {
  const g: Graph = { nodes: new Map(), adj: new Map(), dups: new Map(), parties: new Set(), folded: new Map(), foldedPeople: new Map(), builtAt: Date.now() };

  let people;
  try {
    people = await db.execute(sql`select id, name, slug, party, chamber from people p where not exists (select 1 from person_combines pc where pc.merged_id = p.id and pc.undone_at is null)`);
    // Folded-in person pages: their old addresses lead to the page they were folded into.
    const pf = await db.execute(sql`select p.id, p.slug, c.kept_id from person_combines c join people p on p.id = c.merged_id where c.undone_at is null`);
    for (const r of pf.rows as any[]) g.foldedPeople.set(String(r.id), Number(r.kept_id)), g.foldedPeople.set(String(r.slug), Number(r.kept_id));
  } catch {
    people = await db.execute(sql`select id, name, slug, party, chamber from people`);
  }
  for (const r of people.rows as any[]) {
    const sub = [r.party, r.chamber].filter(Boolean).join(" · ") || null;
    g.nodes.set(`person:${r.id}`, { key: `person:${r.id}`, type: "person", id: String(r.id), name: r.name, slug: r.slug, subtitle: sub });
  }
  const orgs = await db.execute(sql`select id, name, slug, org_type, companies_house_id from organisations o where ${notFolded("o")}`);
  // Folded-in pages: their old addresses lead to the page they were folded into.
  try {
    const f = await db.execute(sql`select o.id, o.slug, c.kept_id from organisation_combines c join organisations o on o.id = c.merged_id where c.undone_at is null`);
    for (const r of f.rows as any[]) g.folded.set(String(r.id), Number(r.kept_id)), g.folded.set(String(r.slug), Number(r.kept_id));
  } catch {
    // Table missing on an old database.
  }
  const nameCombined = await recordIdsCombinedByName();
  for (const id of await recordIdsCombinedIntoPeople()) nameCombined.add(id);
  for (const r of orgs.rows as any[]) {
    const sub = [r.org_type, r.companies_house_id ? `Company ${r.companies_house_id}` : null].filter(Boolean).join(" · ") || null;
    g.nodes.set(`organisation:${r.id}`, { key: `organisation:${r.id}`, type: "organisation", id: String(r.id), name: r.name, slug: r.slug, subtitle: sub });
    if (/political party/i.test(String(r.org_type ?? ""))) g.parties.add(`organisation:${r.id}`);
  }
  const appgs = await db.execute(sql`select id, name, slug from appgs`);
  for (const r of appgs.rows as any[]) {
    g.nodes.set(`appg:${r.id}`, { key: `appg:${r.id}`, type: "appg", id: String(r.id), name: `APPG: ${r.name}`, slug: r.slug, subtitle: "All-party parliamentary group" });
  }

  // 1. Records, aggregated per linked pair.
  const rec = await db.execute(sql`
    with r as (
      select r.id, r.record_type::text as record_type, r.amount, r.date, r.directness::text as directness,
             r.person_id, r.organisation_id, r.recipient_organisation_id, r.appg_id,
             s.name as source_name, i.interest_type
      from records r
      left join sources s on s.id = r.source_id
      left join interest_details i on i.record_id = r.id
      where r.review_status in ('auto_ingested', 'human_checked', 'corrected')
    ),
    e as (
      select 'person' as at, person_id as aid, 'organisation' as bt, organisation_id as bid, false as appg_link, r.* from r
        where person_id is not null and organisation_id is not null
      union all
      select 'person', person_id, 'appg', appg_id, true, r.* from r where person_id is not null and appg_id is not null
      union all
      select 'organisation', organisation_id, 'appg', appg_id, true, r.* from r
        where organisation_id is not null and appg_id is not null and person_id is null
      union all
      select 'organisation', organisation_id, 'organisation', recipient_organisation_id, false, r.* from r
        where organisation_id is not null and recipient_organisation_id is not null
    )
    select at, aid, bt, bid, appg_link, id, coalesce(interest_type, record_type) as kind, amount, date, directness, source_name
    from e order by date desc nulls last`);
  for (const r of rec.rows as any[]) {
    const a = `${r.at}:${r.aid}`;
    const b = `${r.bt}:${r.bid}`;
    if (!g.nodes.has(a) || !g.nodes.has(b) || a === b) continue;
    const d = iso(r.date);
    const amt = r.amount == null ? null : Number(r.amount);
    // addEdge calls this once per direction, on two separate Edge objects.
    const kind = String(r.kind);
    const lbl = label(kind, r.appg_link, r.at);
    const flow = flowOf(kind, r.at, r.bt);
    addEdge(g, a, b, (e, isA) => {
      e.how.add(lbl);
      addFlow(e, flow ? ((flow[1] === "a") === isA ? "out" : "in") : "none", lbl, flow?.[0] ?? null, amt);
      e.count++;
      if (amt != null && Number.isFinite(amt)) {
        e.amount += amt;
        e.hasAmount = true;
      }
      if (d) {
        if (!e.first || d < e.first) e.first = d;
        if (!e.last || d > e.last) e.last = d;
      }
      if (e.ids.length < 5) e.ids.push(Number(r.id));
      if (r.source_name) e.sources.add(r.source_name);
      // A record that reached this page only because two pages share a name is an inferred link.
      if (r.directness !== "inferred" && !nameCombined.has(Number(r.id))) e.inferred = false;
    });
  }

  // 2. Companies House officers (only for companies we hold).
  try {
    const off = await db.execute(sql`
      select o.id as org_id, co.ch_officer_id, max(co.name) as name,
             string_agg(distinct co.officer_role, ', ') as roles,
             min(co.appointed_on) as appointed, max(co.resigned_on) as resigned,
             bool_or(co.resigned_on is null) as current
      from ch_officers co
      join organisations o on o.companies_house_id = co.company_number
      group by o.id, co.ch_officer_id`);
    for (const r of off.rows as any[]) {
      const ok = `officer:${r.ch_officer_id}`;
      if (!g.nodes.has(ok)) {
        g.nodes.set(ok, { key: ok, type: "officer", id: String(r.ch_officer_id), name: titleCase(String(r.name)), slug: null, subtitle: "Company officer (Companies House)" });
      }
      const roles = String(r.roles ?? "officer").split(", ").map((x) => x.replace(/-/g, " "));
      addEdge(g, `organisation:${r.org_id}`, ok, (e, isOrg) => {
        for (const role of roles) {
          const lbl = r.current ? capital(role) : `${capital(role)} (resigned)`;
          e.how.add(lbl);
          // The officer holds the role in the company.
          addFlow(e, isOrg ? "in" : "out", lbl, r.current ? `is listed as ${role} of` : `was listed as ${role} of`, null);
        }
        e.count++;
        const a = iso(r.appointed);
        const z = iso(r.resigned);
        if (a && (!e.first || a < e.first)) e.first = a;
        if (z && (!e.last || z > e.last)) e.last = z;
        e.sources.add("Companies House");
        e.inferred = false;
      });
    }
    const matches = await db.execute(sql`
      select cm.person_id, co.ch_officer_id, cm.review_status::text as review_status
      from ch_person_matches cm join ch_officers co on co.id = cm.ch_officer_id
      where cm.person_id is not null and cm.review_status <> 'disputed'`);
    for (const r of matches.rows as any[]) {
      const pk = `person:${r.person_id}`;
      const ok = `officer:${r.ch_officer_id}`;
      if (!g.nodes.has(pk) || !g.nodes.has(ok)) continue;
      const checked = r.review_status === "human_checked" || r.review_status === "corrected";
      addEdge(g, pk, ok, (e) => {
        const lbl = checked ? "Same person (checked)" : "Possibly the same person (name match only)";
        e.how.add(lbl);
        addFlow(e, "none", lbl, null, null);
        e.count++;
        e.sources.add("Companies House");
        if (checked) e.inferred = false;
      });
    }
  } catch {
    // Companies House tables may be empty or missing on a fresh database.
  }

  // 2b. Declared payments for MPs' second jobs (Register of Members' Financial Interests). Each
  //     payment belongs to a job entry by the register's own ID, and that entry is already a
  //     record linking the MP to the payer, so the payment amounts go on that same link.
  //     One-off payments are added up; regular payments are counted only (each is a rate per period).
  try {
    const pay = await db.execute(sql`
      select r.person_id, r.organisation_id, j.payment_kind, j.value, coalesce(j.received_date, j.start_date) as d
      from second_job_payments j
      join records r on r.external_id = j.parent_interest_id::text and r.external_id_type = 'rmfi_interest_id'
      where r.person_id is not null and r.organisation_id is not null`);
    for (const r of pay.rows as any[]) {
      const a = `person:${r.person_id}`;
      const b = `organisation:${r.organisation_id}`;
      if (!g.nodes.has(a) || !g.nodes.has(b)) continue;
      const oneOff = String(r.payment_kind) !== "Ongoing";
      const amt = oneOff && r.value != null ? Number(r.value) : null;
      const lbl = oneOff ? "Payments for work (declared)" : "Regular payments for work (declared, not added up)";
      const d = iso(r.d);
      addEdge(g, a, b, (e, isPerson) => {
        e.how.add(lbl);
        addFlow(e, isPerson ? "in" : "out", lbl, "paid for work", amt);
        if (amt != null && Number.isFinite(amt)) {
          e.amount += amt;
          e.hasAmount = true;
        }
        if (d) {
          if (!e.first || d < e.first) e.first = d;
          if (!e.last || d > e.last) e.last = d;
        }
        e.sources.add("Register of Members' Financial Interests");
        e.inferred = false;
      });
    }
  } catch {
    // Second-jobs table may be missing on a fresh database.
  }

  // 2c. Party: Parliament lists each MP's and peer's party. Linked to the party's page from the
  //     Electoral Commission register through a fixed list of party names (see PARTY_PAGES).
  const partyOrg = new Map<string, string>();
  const partyRows = await db.execute(sql`
    select o.id, o.name, (select count(*) from records r where r.recipient_organisation_id = o.id) as n
    from organisations o where o.org_type ilike '%political party%' order by n desc`);
  for (const r of partyRows.rows as any[]) if (!partyOrg.has(r.name)) partyOrg.set(r.name, `organisation:${r.id}`);
  for (const r of people.rows as any[]) {
    const pageName = PARTY_PAGES[String(r.party ?? "")];
    const b = pageName ? partyOrg.get(pageName) : undefined;
    const a = `person:${r.id}`;
    if (!b || !g.nodes.has(b)) continue;
    const lbl = `Party (Parliament lists them as ${r.party})`;
    addEdge(g, a, b, (e, isPerson) => {
      e.how.add(lbl);
      addFlow(e, isPerson ? "out" : "in", lbl, "is listed by Parliament as a member of", null);
      e.count++;
      e.sources.add("UK Parliament Members API");
      e.inferred = false;
    });
  }

  // 3. Names in ministers' gifts, hospitality and meetings records that equal an organisation
  //    page's name. Name match only, so the link is always INFERRED.
  try {
    const { getNameMatchesInRecords } = await import("./suggestions");
    for (const m of await getNameMatchesInRecords()) {
      const a = `person:${m.personId}`;
      const b = `organisation:${m.orgId}`;
      if (!g.nodes.has(a) || !g.nodes.has(b)) continue;
      const lbl =
        m.kind === "Meeting"
          ? "in a ministerial meeting record (matched by name only)"
          : `${m.kind === "Gift" ? "Gift" : m.kind === "Hospitality" ? "Hospitality" : m.kind} (matched by name only)`;
      const verb = m.kind === "Gift" || m.kind === "Hospitality" ? "gave gifts or hospitality to (matched by name only)" : null;
      addEdge(g, a, b, (e, isPerson) => {
        e.how.add(lbl);
        addFlow(e, verb ? (isPerson ? "in" : "out") : "none", lbl, verb, null);
        e.count++;
        if (m.kind === "Meeting") e.meetingNameMatches++;
        if (m.date) {
          if (!e.first || m.date < e.first) e.first = m.date;
          if (!e.last || m.date > e.last) e.last = m.date;
        }
        if (e.ids.length < 5) e.ids.push(m.recordId);
        e.sources.add("Ministers' gifts, hospitality and meetings (GOV.UK)");
      });
    }
  } catch {
    /* optional */
  }

  // 3b. Individual donors with the same name but separate Electoral Commission donor IDs. The
  //     Commission often gives one person a new donor ID for each party or person they give to.
  //     The pages are never merged; they are linked here by name only, so the link is INFERRED
  //     and only used when name-only links are switched on.
  try {
    const { plainName } = await import("./summary");
    const donors = await db.execute(sql`
      select o.id, o.name from organisations o
      where o.org_type = 'Individual donor' and ${notFolded("o")}`);
    const byName = new Map<string, string[]>();
    for (const r of donors.rows as { id: number; name: string }[]) {
      const k0 = plainName(r.name);
      if (k0.split(" ").length < 2) continue;
      // Spaces left out, so "Adrian R B Johnson" and "Adrian RB Johnson" are grouped too.
      const k = k0.replace(/ /g, "");
      const key = `organisation:${r.id}`;
      if (!g.nodes.has(key)) continue;
      byName.set(k, [...(byName.get(k) ?? []), key]);
    }
    const lbl = "Possibly the same person (same name, separate Electoral Commission donor IDs)";
    for (const keys of byName.values()) {
      if (keys.length < 2 || keys.length > 30) continue;
      for (let i = 0; i < keys.length; i++)
        for (let j = i + 1; j < keys.length; j++)
          addEdge(g, keys[i]!, keys[j]!, (e) => {
            e.how.add(lbl);
            addFlow(e, "none", lbl, null, null);
            e.count++;
            e.sources.add("Electoral Commission");
          });
    }
  } catch {
    /* optional */
  }

  // 4. Possible duplicates (shown, never merged).
  try {
    const d = await db.execute(sql`
      select entity_type::text as t, entity_id_low as a, entity_id_high as b
      from entity_duplicate_suggestions where review_status <> 'rejected'`);
    for (const r of d.rows as any[]) {
      const a = `${r.t}:${r.a}`;
      const b = `${r.t}:${r.b}`;
      if (!g.dups.has(a)) g.dups.set(a, new Set());
      if (!g.dups.has(b)) g.dups.set(b, new Set());
      g.dups.get(a)!.add(b);
      g.dups.get(b)!.add(a);
    }
  } catch {
    /* optional */
  }
  return g;
}

function capital(s: string) {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}
function titleCase(s: string) {
  // Companies House gives "SURNAME, Forename Middle": show "Forename Middle Surname".
  const [last, rest] = s.split(",").map((x) => x.trim());
  const name = rest ? `${rest} ${last}` : s;
  return name
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .replace(/\bMc([a-z])/g, (_m, c: string) => `Mc${c.toUpperCase()}`);
}

export async function getConnectionsGraph(): Promise<Graph> {
  if (cache && Date.now() - cache.builtAt < TTL_MS) return cache;
  if (!building) {
    building = buildGraph()
      .then((g) => {
        cache = g;
        return g;
      })
      .finally(() => {
        building = null;
      });
  }
  // Serve the old graph while a new one builds, if we have one.
  return cache ?? building;
}

function toLink(g: Graph, from: string, to: string, e: Edge): ConnectionLink {
  const order = { in: 0, out: 1, none: 2 };
  return {
    node: g.nodes.get(to)!,
    flows: [...e.flows.values()]
      .map((f) => ({ direction: f.direction, label: f.label, verb: f.verb, count: f.count, amount: f.hasAmount ? Math.round(f.amount * 100) / 100 : null }))
      .sort((x, y) => order[x.direction] - order[y.direction] || x.label.localeCompare(y.label)),
    how: [...e.how].sort(),
    recordCount: e.count,
    amount: e.hasAmount ? Math.round(e.amount * 100) / 100 : null,
    firstDate: e.first,
    lastDate: e.last,
    recordIds: e.ids,
    sources: [...e.sources].sort(),
    inferred: e.inferred,
    otherLinks: Math.max(0, (g.adj.get(to)?.size ?? 0) - 1),
    possibleDuplicates: [...(g.dups.get(to) ?? [])].filter((k) => k !== from).map((k) => g.nodes.get(k)?.name).filter((n): n is string => !!n),
  };
}

const TYPE_ORDER: Record<NodeType, number> = { person: 0, organisation: 1, officer: 2, appg: 3 };

/** Which group a link is listed under: to the viewed node, from it, both ways, or no direction. */
export function linkGroup(l: Pick<ConnectionLink, "flows">): "in" | "out" | "both" | "none" {
  const i = l.flows.some((f) => f.direction === "in");
  const o = l.flows.some((f) => f.direction === "out");
  return i && o ? "both" : i ? "in" : o ? "out" : "none";
}
const GROUP_ORDER = { in: 0, out: 1, both: 2, none: 3 };

/** Everything directly linked to one node, grouped by type then A–Z (no ranking). */
export async function getConnections(key: string, opts: { limit?: number; offset?: number; sort?: "records" | null } = {}) {
  const g = await getConnectionsGraph();
  const node = g.nodes.get(key);
  if (!node) return null;
  // "records": most records first, so a picture with room for only a few names draws the busiest links
  // (a drawing choice, not a ranking shown to readers). Otherwise grouped by type then A-Z.
  const all = [...(g.adj.get(key) ?? new Map()).entries()]
    .map(([to, e]) => toLink(g, key, to, e))
    .sort((a, b) =>
      opts.sort === "records"
        ? b.recordCount - a.recordCount || a.node.name.localeCompare(b.node.name)
        : GROUP_ORDER[linkGroup(a)] - GROUP_ORDER[linkGroup(b)] ||
          TYPE_ORDER[a.node.type] - TYPE_ORDER[b.node.type] ||
          a.node.name.localeCompare(b.node.name),
    );
  const groups = { in: 0, out: 0, both: 0, none: 0 };
  for (const l of all) groups[linkGroup(l)]++;
  const offset = Math.max(0, opts.offset ?? 0);
  const limit = Math.min(500, Math.max(1, opts.limit ?? 200));
  return {
    node,
    total: all.length,
    groups,
    links: all.slice(offset, offset + limit),
    possibleDuplicates: [...(g.dups.get(key) ?? [])].map((k) => g.nodes.get(k)).filter(Boolean),
  };
}

/**
 * Every direct link between any two of the given names (at most 300). Used by the web picture to draw
 * links that go across branches, whichever names were opened to put them there.
 */
export async function getLinksBetween(keys: string[]) {
  const g = await getConnectionsGraph();
  const set = [...new Set(keys)].filter((k) => g.nodes.has(k)).slice(0, 300);
  const out: { from: string; to: string; link: ConnectionLink }[] = [];
  for (let i = 0; i < set.length; i++) {
    const adj = g.adj.get(set[i]);
    if (!adj) continue;
    for (let j = i + 1; j < set.length; j++) {
      const e = adj.get(set[j]);
      if (e) out.push({ from: set[i], to: set[j], link: toLink(g, set[i], set[j], e) });
    }
  }
  return { links: out };
}

/** Resolve "person:slug" style references used in URLs. */
export async function resolveConnectionKey(type: string, idOrSlug: string): Promise<string | null> {
  const g = await getConnectionsGraph();
  const t = type === "organization" ? "organisation" : type;
  if (!["person", "organisation", "appg", "officer"].includes(t)) return null;
  const direct = `${t}:${idOrSlug}`;
  if (g.nodes.has(direct)) return direct;
  if (t === "organisation") {
    let k = g.folded.get(idOrSlug);
    for (let i = 0; k != null && i < 10 && !g.nodes.has(`organisation:${k}`); i++) k = g.folded.get(String(k));
    if (k != null && g.nodes.has(`organisation:${k}`)) return `organisation:${k}`;
  }
  if (t === "person") {
    let k = g.foldedPeople.get(idOrSlug);
    for (let i = 0; k != null && i < 10 && !g.nodes.has(`person:${k}`); i++) k = g.foldedPeople.get(String(k));
    if (k != null && g.nodes.has(`person:${k}`)) return `person:${k}`;
  }
  for (const n of g.nodes.values()) if (n.type === t && n.slug === idOrSlug) return n.key;
  return null;
}

/** The furthest the chain search and the steps-away view go. */
export const MAX_STEPS = 7;
/** Long chains can be very many; the search stops after this much work or time and says so. */
const SEARCH_BUDGET = 5_000_000;
const SEARCH_MS = 3000;

export type ConnectionChain = { nodes: ConnectionNode[]; steps: Omit<ConnectionLink, "node" | "otherLinks" | "possibleDuplicates">[]; inferred: boolean };

/**
 * Every chain of links between two nodes, up to maxSteps steps, shortest first (then A–Z).
 * Uses distances from both ends to only walk through nodes that can still reach the end in time.
 */
export async function findChains(
  fromKey: string,
  toKey: string,
  opts: { maxSteps?: number; maxChains?: number; includeInferred?: boolean; includeMeetingMatches?: boolean; avoid?: string[]; noParties?: boolean } = {},
) {
  const g = await getConnectionsGraph();
  const blocked = blockedSet(g, opts, [fromKey, toKey]);
  const maxSteps = Math.min(MAX_STEPS, Math.max(1, opts.maxSteps ?? 4));
  const maxChains = Math.min(100, Math.max(1, opts.maxChains ?? 30));
  if (!g.nodes.has(fromKey) || !g.nodes.has(toKey) || fromKey === toKey) return { chains: [], truncated: false, leftOutMeetingMatches: false };
  // A link made only of meetings matched by name is weak: many unrelated people "meet" the same
  // body's name. Such links are left out unless asked for, even when inferred links are on.
  const meetingOnly = (e: Edge) => e.inferred && e.meetingNameMatches > 0 && e.meetingNameMatches === e.count;
  const verified = (e: Edge) => !e.inferred;
  const allowed = (e: Edge) => !e.inferred || (!!opts.includeInferred && (opts.includeMeetingMatches || !meetingOnly(e)));
  // Verified-only chains first, so they are never crowded out by inferred ones.
  const first = searchChains(g, fromKey, toKey, maxSteps, maxChains, verified, blocked);
  let paths = first.paths;
  let truncated = first.truncated;
  if (opts.includeInferred && !truncated) {
    const more = searchChains(g, fromKey, toKey, maxSteps, maxChains, allowed, blocked);
    const have = new Set(paths.map((p) => p.join(">")));
    for (const p of more.paths) {
      if (paths.length >= maxChains) {
        truncated = true;
        break;
      }
      if (!have.has(p.join(">"))) paths.push(p);
    }
    truncated = truncated || more.truncated;
    // Shortest first; among equal lengths, fewer inferred steps first.
    const weak = (p: string[]) => p.slice(1).filter((k, i) => g.adj.get(p[i])!.get(k)!.inferred).length;
    paths = paths.map((p, i) => ({ p, i })).sort((a, b) => a.p.length - b.p.length || weak(a.p) - weak(b.p) || a.i - b.i).map((x) => x.p);
  }
  // Would leaving out meeting-only name matches have hidden anything? Tell the reader if so.
  let leftOutMeetingMatches = false;
  if (opts.includeInferred && !opts.includeMeetingMatches && paths.length < maxChains) {
    const withMeetings = searchChains(g, fromKey, toKey, maxSteps, paths.length + 1, () => true, blocked);
    leftOutMeetingMatches = withMeetings.paths.length > paths.length;
  }

  return {
    truncated,
    leftOutMeetingMatches,
    chains: paths.map((p): ConnectionChain => {
      const steps = p.slice(1).map((k, i) => {
        const { node: _n, otherLinks: _o, possibleDuplicates: _p, ...rest } = toLink(g, p[i], k, g.adj.get(p[i])!.get(k)!);
        return rest;
      });
      return { nodes: p.map((k) => g.nodes.get(k)!), steps, inferred: steps.some((s) => s.inferred) };
    }),
  };
}

/** Names a chain may start or end at but not pass through: those chosen, plus parties when asked. */
function blockedSet(g: Graph, opts: { avoid?: string[]; noParties?: boolean }, ends: string[]) {
  const b = new Set(opts.avoid ?? []);
  if (opts.noParties) for (const k of g.parties) b.add(k);
  for (const k of ends) b.delete(k);
  return b;
}

function searchChains(g: Graph, fromKey: string, toKey: string, maxSteps: number, maxChains: number, useEdge: (e: Edge) => boolean, blocked: Set<string> = new Set()) {

  const dist = (start: string) => {
    const d = new Map<string, number>([[start, 0]]);
    let frontier = [start];
    for (let step = 1; step <= maxSteps && frontier.length; step++) {
      const next: string[] = [];
      for (const k of frontier) {
        if (k !== start && blocked.has(k)) continue;
        for (const [n, e] of g.adj.get(k) ?? []) {
          if (!useEdge(e) || d.has(n)) continue;
          d.set(n, step);
          next.push(n);
        }
      }
      frontier = next;
    }
    return d;
  };
  const dTo = dist(toKey);
  if (!dTo.has(fromKey)) return { paths: [] as string[][], truncated: false };

  const chains: string[][] = [];
  let truncated = false;
  let work = 0;
  let ticks = 0;
  const startedAt = Date.now();
  // Search lengths in increasing order so shorter chains come first.
  for (let len = dTo.get(fromKey)!; len <= maxSteps && !truncated; len++) {
    const path = [fromKey];
    const seen = new Set([fromKey]);
    const walk = (k: string) => {
      if (truncated) return;
      const left = len - (path.length - 1);
      if (k === toKey) {
        if (left === 0) chains.push([...path]);
        return;
      }
      if (left <= 0) return;
      const adj = g.adj.get(k);
      work += 1 + (adj?.size ?? 0);
      if (work > SEARCH_BUDGET || (++ticks % 256 === 0 && Date.now() - startedAt > SEARCH_MS)) {
        truncated = true;
        return;
      }
      const nexts = [...(adj ?? [])]
        .filter(([n, e]) => useEdge(e) && !seen.has(n) && !blocked.has(n) && (dTo.get(n) ?? Infinity) <= left - 1)
        .map(([n]) => n)
        .sort((a, b) => g.nodes.get(a)!.name.localeCompare(g.nodes.get(b)!.name));
      for (const n of nexts) {
        if (chains.length >= maxChains) {
          truncated = true;
          return;
        }
        path.push(n);
        seen.add(n);
        walk(n);
        path.pop();
        seen.delete(n);
      }
    };
    walk(fromKey);
  }
  return { paths: chains, truncated };
}

/** Name search across the graph, for the path finder's pickers (includes company officers). */
export async function searchConnectionNodes(q: string, limit = 10) {
  const g = await getConnectionsGraph();
  const needle = q.trim().toLowerCase();
  if (needle.length < 2) return [];
  const words = needle.split(/[^a-z0-9']+/).filter((w) => w.length >= 2);
  const esc = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const wordRes = words.map((w) => new RegExp(`\\b${esc(w)}\\b`));
  const wholeRe = new RegExp(`\\b${esc(needle)}\\b`);
  // Best text match first: exact, starts with, whole word ("Hester" before "Chester"), all words, then the rest.
  const rank = (name: string) => {
    const l = name.toLowerCase();
    if (l === needle) return 0;
    if (wholeRe.test(l)) return l.startsWith(needle) ? 1 : 2;
    if (words.length > 1 && wordRes.every((r) => r.test(l))) return 3;
    if (l.startsWith(needle)) return 3.5;
    if (l.includes(needle)) return 4;
    return 5;
  };
  const out: { n: ConnectionNode; r: number }[] = [];
  for (const n of g.nodes.values()) {
    if (!g.adj.has(n.key) && n.type !== "person") continue;
    const l = n.name.toLowerCase();
    if (l.includes(needle) || (words.length > 1 && words.every((w) => l.includes(w)))) out.push({ n, r: rank(n.name) });
  }
  return out
    .sort((a, b) => a.r - b.r || (a.n.type === "officer" ? 1 : 0) - (b.n.type === "officer" ? 1 : 0) || a.n.name.length - b.n.name.length || a.n.name.localeCompare(b.n.name))
    .slice(0, limit)
    .map((x) => x.n);
}

export type TimelineEvent = {
  recordId: number;
  date: string | null;
  label: string;
  title: string;
  /** Which way, relative to the name the timeline is for. */
  direction: "out" | "in" | "none";
  verb: string | null;
  other: ConnectionNode;
  amount: number | null;
  inferred: boolean;
  source: string | null;
};

/**
 * Every record that links one name to another, newest first, each with its direction.
 * withKey narrows it to the records shared with one other name.
 */
export async function getTimeline(key: string, opts: { withKey?: string | null; limit?: number } = {}) {
  const g = await getConnectionsGraph();
  const node = g.nodes.get(key);
  if (!node || node.type === "officer") return node ? { node, events: [] as TimelineEvent[], truncated: false } : null;
  const id = Number(node.id);
  const limit = Math.min(3000, Math.max(1, opts.limit ?? 1500));
  const where =
    node.type === "person"
      ? sql`r.person_id = ${id}`
      : node.type === "organisation"
        ? sql`(r.organisation_id = ${id} or r.recipient_organisation_id = ${id})`
        : sql`r.appg_id = ${id}`;
  const rows = await db.execute(sql`
    select r.id, r.title, r.date, r.amount, r.directness::text as directness, r.person_id, r.organisation_id,
           r.recipient_organisation_id, r.appg_id, coalesce(i.interest_type, r.record_type::text) as kind, s.name as source_name
    from records r
    left join interest_details i on i.record_id = r.id
    left join sources s on s.id = r.source_id
    where ${where} and r.review_status in ('auto_ingested', 'human_checked', 'corrected')
    order by r.date desc nulls last, r.id desc
    limit ${limit + 1}`);
  const events: TimelineEvent[] = [];
  for (const r of rows.rows.slice(0, limit) as any[]) {
    const kind = String(r.kind);
    // The pairs this record links, written the same way as in the graph (a, b).
    const pairs: [string, string, string, string, boolean][] = [];
    if (r.person_id && r.organisation_id) pairs.push(["person", r.person_id, "organisation", r.organisation_id, false]);
    if (r.person_id && r.appg_id) pairs.push(["person", r.person_id, "appg", r.appg_id, true]);
    if (!r.person_id && r.organisation_id && r.appg_id) pairs.push(["organisation", r.organisation_id, "appg", r.appg_id, true]);
    if (r.organisation_id && r.recipient_organisation_id) pairs.push(["organisation", r.organisation_id, "organisation", r.recipient_organisation_id, false]);
    for (const [at, aid, bt, bid, appgLink] of pairs) {
      const a = `${at}:${aid}`;
      const b = `${bt}:${bid}`;
      if (a !== key && b !== key) continue;
      const otherKey = a === key ? b : a;
      if (opts.withKey && otherKey !== opts.withKey) continue;
      const other = g.nodes.get(otherKey);
      if (!other) continue;
      const flow = flowOf(kind, at, bt);
      const isA = a === key;
      events.push({
        recordId: Number(r.id),
        date: iso(r.date),
        label: label(kind, appgLink, at),
        title: String(r.title ?? ""),
        direction: flow ? ((flow[1] === "a") === isA ? "out" : "in") : "none",
        verb: flow?.[0] ?? null,
        other,
        amount: r.amount == null ? null : Number(r.amount),
        inferred: r.directness === "inferred",
        source: r.source_name ?? null,
      });
    }
  }
  return { node, events, truncated: rows.rows.length > limit };
}

/** Names linked to every one of the given names, A–Z, with each name's own link to it. */
export async function getCommonLinks(keys: string[]) {
  const g = await getConnectionsGraph();
  const nodes = keys.map((k) => g.nodes.get(k));
  if (nodes.some((n) => !n) || keys.length < 2) return null;
  const sets = keys.map((k) => g.adj.get(k) ?? new Map<string, Edge>());
  const [first, ...rest] = sets;
  const common: { node: ConnectionNode; links: Omit<ConnectionLink, "node" | "otherLinks" | "possibleDuplicates">[] }[] = [];
  for (const other of first.keys()) {
    if (keys.includes(other) || !rest.every((s) => s.has(other))) continue;
    common.push({
      node: g.nodes.get(other)!,
      links: keys.map((k, i) => {
        const { node: _n, otherLinks: _o, possibleDuplicates: _p, ...l } = toLink(g, k, other, sets[i].get(other)!);
        return l;
      }),
    });
  }
  common.sort((x, y) => TYPE_ORDER[x.node.type] - TYPE_ORDER[y.node.type] || x.node.name.localeCompare(y.node.name));
  // Direct links between the chosen names themselves.
  const between: { from: ConnectionNode; to: ConnectionNode; link: Omit<ConnectionLink, "node" | "otherLinks" | "possibleDuplicates"> }[] = [];
  keys.forEach((k, i) =>
    keys.slice(i + 1).forEach((k2) => {
      const e = g.adj.get(k)?.get(k2);
      if (e) {
        const { node: _n, otherLinks: _o, possibleDuplicates: _p, ...l } = toLink(g, k, k2, e);
        between.push({ from: g.nodes.get(k)!, to: g.nodes.get(k2)!, link: l });
      }
    }),
  );
  return { nodes: nodes as ConnectionNode[], common, between };
}

export type MapPerson = { key: string; name: string; slug: string | null; party: string | null; match: boolean; detail: string[] };

/**
 * People who have sat for each Commons seat in our records, keyed by constituency name.
 * With linkKey, marks those linked to that name (and how). With kind, marks those with
 * at least one link of that kind. Yes or no only: nothing is scored or ranked.
 */
export async function getMapData(opts: { linkKey?: string | null; kind?: string | null } = {}) {
  const g = await getConnectionsGraph();
  const people = await db.execute(sql`select id, name, slug, party, constituency from people where chamber = 'House of Commons' and constituency is not null`);
  const seats: Record<string, MapPerson[]> = {};
  const kinds = new Set<string>();
  const link = opts.linkKey ? g.nodes.get(opts.linkKey) ?? null : null;
  for (const r of people.rows as any[]) {
    const key = `person:${r.id}`;
    const adj = g.adj.get(key);
    if (adj) for (const e of adj.values()) for (const h of e.how) kinds.add(h);
    let match = false;
    const detail: string[] = [];
    if (link && adj?.has(link.key)) {
      match = true;
      const e = adj.get(link.key)!;
      for (const f of e.flows.values()) {
        if (f.direction === "in" && f.verb) detail.push(`${link.name} ${f.verb} ${r.name}`);
        else if (f.direction === "out" && f.verb) detail.push(`${r.name} ${f.verb} ${link.name}`);
        else detail.push(`${f.label}: named together`);
      }
    } else if (!link && opts.kind && adj) {
      for (const [other, e] of adj) {
        if (e.how.has(opts.kind)) {
          match = true;
          if (detail.length < 5) detail.push(`${opts.kind}: ${g.nodes.get(other)?.name ?? ""}`);
        }
      }
    }
    (seats[String(r.constituency)] ??= []).push({ key, name: r.name, slug: r.slug, party: r.party ?? null, match, detail });
  }
  return { link, kinds: [...kinds].sort(), seats };
}


/**
 * Names that a person's records give (gift givers, hosts, people met) but that are not linked to
 * a page on this site, because the source gives only the name as written. Listed so that nothing
 * the profile shows goes missing here.
 */
export async function getUnlinkedNames(key: string) {
  const [type, id] = key.split(":");
  if (type !== "person" || !/^\d+$/.test(id ?? "")) return [];
  const r = await db.execute(sql`
    select trim(split_part(title, ' – ', 2)) as name,
      case when title ilike 'Ministerial gift%' then 'Gift'
           when title ilike 'Ministerial hospitality%' then 'Hospitality'
           when title ilike 'Ministerial meeting%' then 'Meeting'
           when title ilike 'Ministerial travel%' then 'Travel'
           else 'Other' end as kind,
      count(*)::int as count, min(date)::date::text as first, max(date)::date::text as last,
      array_agg(id order by date desc) as record_ids
    from records
    where person_id = ${Number(id)} and organisation_id is null and recipient_organisation_id is null
      and external_id_type = 'ministers_transparency'
      and review_status in ('auto_ingested', 'human_checked', 'corrected')
      and position(' – ' in title) > 0
    group by 1, 2
    order by lower(trim(split_part(title, ' – ', 2))), 2`);
  // Organisation pages whose name equals a name in these records (a suggestion, name match only).
  const { getNameMatchesInRecords } = await import("./suggestions");
  const mine = (await getNameMatchesInRecords()).filter((m) => m.personId === Number(id));
  const orgIds = [...new Set(mine.map((m) => m.orgId))];
  const orgs = orgIds.length
    ? ((await db.execute(sql`select id, name, slug from organisations where id in (${sql.join(orgIds.map((i) => sql`${i}`), sql`, `)})`)).rows as any[])
    : [];
  const O = new Map(orgs.map((o) => [Number(o.id), { name: String(o.name), slug: o.slug as string | null }]));
  const byRecord = new Map<number, number[]>();
  for (const m of mine) byRecord.set(m.recordId, [...(byRecord.get(m.recordId) ?? []), m.orgId]);
  return (r.rows as { name: string; kind: string; count: number; first: string | null; last: string | null; record_ids: number[] }[])
    .filter((x) => x.name)
    .map((x) => {
      const possible = [...new Set(x.record_ids.flatMap((rid) => byRecord.get(Number(rid)) ?? []))].map((oid) => O.get(oid)).filter(Boolean) as { name: string; slug: string | null }[];
      return { name: x.name, kind: x.kind, count: x.count, first: x.first, last: x.last, recordIds: x.record_ids.slice(0, 20), possibleOrgs: possible };
    });
}

export type DegreeOpts = { includeInferred?: boolean; includeMeetingMatches?: boolean; avoid?: string[]; noParties?: boolean };

/** A name with more links than this is offered as one to leave out of the steps-away search. */
const WIDE_LINKS = 200;

type Layers = { builtAt: number; via: Map<string, string>; byStep: string[][] };
const layerCache = new Map<string, Layers>();

/**
 * Every name that can be reached from one name, one step at a time, up to MAX_STEPS steps.
 * "via" keeps, for each name, the first name A to Z at the step before that links to it, so the
 * chain can be shown. Names in `avoid` can be reached but the search does not go on through them.
 */
async function layersFrom(key: string, opts: DegreeOpts): Promise<Layers | null> {
  const g = await getConnectionsGraph();
  if (!g.nodes.has(key)) return null;
  const avoid = blockedSet(g, opts, [key]);
  const ck = `${key}|${opts.includeInferred ? 1 : 0}|${opts.includeMeetingMatches ? 1 : 0}|${opts.noParties ? 1 : 0}|${[...(opts.avoid ?? [])].sort().join(",")}`;
  const hit = layerCache.get(ck);
  if (hit && hit.builtAt === g.builtAt) return hit;

  const meetingOnly = (e: Edge) => e.inferred && e.meetingNameMatches > 0 && e.meetingNameMatches === e.count;
  const allowed = (e: Edge) => !e.inferred || (!!opts.includeInferred && (opts.includeMeetingMatches || !meetingOnly(e)));
  const name = (k: string) => g.nodes.get(k)?.name ?? k;

  const step = new Map<string, number>([[key, 0]]);
  const via = new Map<string, string>();
  const byStep: string[][] = [[key]];
  let frontier = [key];
  for (let s = 1; s <= MAX_STEPS && frontier.length; s++) {
    // Walk the frontier A to Z so "via" is the first name A to Z, never chosen by size.
    frontier.sort((a, b) => name(a).localeCompare(name(b)));
    const next: string[] = [];
    for (const k of frontier) {
      if (s > 1 && avoid.has(k)) continue;
      for (const [n, e] of g.adj.get(k) ?? []) {
        if (step.has(n) || !allowed(e)) continue;
        step.set(n, s);
        via.set(n, k);
        next.push(n);
      }
    }
    byStep.push(next);
    frontier = next;
  }
  const out = { builtAt: g.builtAt, via, byStep };
  // Each result can hold tens of thousands of names: keep only a few, so the server stays within its memory.
  if (layerCache.size >= 6) layerCache.delete(layerCache.keys().next().value!);
  layerCache.set(ck, out);
  return out;
}

/** How many names are reached at each step from one name, by type. Counts only, no ranking. */
export async function getDegrees(key: string, opts: DegreeOpts = {}) {
  const g = await getConnectionsGraph();
  const L = await layersFrom(key, opts);
  if (!L) return null;
  const steps = [];
  for (let s = 1; s <= MAX_STEPS; s++) {
    const keys = L.byStep[s] ?? [];
    const byType = { person: 0, organisation: 0, appg: 0, officer: 0 };
    for (const k of keys) byType[g.nodes.get(k)!.type]++;
    steps.push({ step: s, count: keys.length, byType });
  }
  const reached = steps.reduce((t, s) => t + s.count, 0);
  // Names the search went on through that each link to many names. Listed A to Z so the reader
  // can choose to leave them out; the number is a fixed cut-off, not a ranking.
  const widely: { node: ConnectionNode; links: number; step: number }[] = [];
  for (let s = 1; s < MAX_STEPS; s++) {
    for (const k of L.byStep[s] ?? []) {
      const n = g.adj.get(k)?.size ?? 0;
      if (n > WIDE_LINKS && !(opts.noParties && g.parties.has(k))) widely.push({ node: g.nodes.get(k)!, links: n, step: s });
    }
  }
  widely.sort((a, b) => a.node.name.localeCompare(b.node.name));
  return {
    widelyLinked: widely.slice(0, 40),
    widelyLinkedMore: Math.max(0, widely.length - 40),
    wideLinks: WIDE_LINKS,
    node: g.nodes.get(key)!,
    maxSteps: MAX_STEPS,
    totalNames: g.nodes.size - 1,
    reached,
    steps,
    noParties: !!opts.noParties,
    avoided: (opts.avoid ?? []).map((k) => g.nodes.get(k)).filter((n): n is ConnectionNode => !!n),
  };
}

/** The names reached at one step, A to Z, each with the chain back to the start (one chain, chosen A to Z). */
export async function getDegreeNames(key: string, stepNo: number, opts: DegreeOpts & { q?: string; offset?: number; limit?: number } = {}) {
  const g = await getConnectionsGraph();
  const L = await layersFrom(key, opts);
  if (!L) return null;
  const s = Math.min(MAX_STEPS, Math.max(1, Math.floor(stepNo)));
  const needle = (opts.q ?? "").trim().toLowerCase();
  const all = (L.byStep[s] ?? [])
    .map((k) => g.nodes.get(k)!)
    .filter((n) => !needle || n.name.toLowerCase().includes(needle))
    .sort((a, b) => a.name.localeCompare(b.name));
  const offset = Math.max(0, opts.offset ?? 0);
  const limit = Math.min(200, Math.max(1, opts.limit ?? 50));
  const names = all.slice(offset, offset + limit).map((n) => {
    const chain: ConnectionNode[] = [n];
    let k = n.key;
    let inferred = false;
    while (L.via.has(k)) {
      const p = L.via.get(k)!;
      if (g.adj.get(p)?.get(k)?.inferred) inferred = true;
      chain.unshift(g.nodes.get(p)!);
      k = p;
    }
    return { node: n, chain, inferred };
  });
  return { step: s, total: all.length, names };
}
