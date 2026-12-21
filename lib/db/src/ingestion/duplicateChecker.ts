/**
 * Duplicate checker.
 *
 * Finds pages that may be the same person or body (same name once titles are ignored, or a
 * spelling variant such as Philip/Phillip or Ed/Edward), looks each pair up in official records,
 * and decides:
 *
 * - "different": official records show two people or bodies (two UK Parliament member numbers,
 *   two Scottish Parliament or NI Assembly person numbers, two Companies House numbers). Kept apart.
 *   Verified.
 * - "same": official records agree. The pages are combined (nothing deleted, can be undone) and
 *   the reasons are stored and shown on the page. "Inferred" whenever no single official number
 *   joins the two pages.
 * - "unsure": the records do not settle it. Kept apart, with the reason.
 *
 * Rules for people (no rule uses the name alone):
 * 1. A page made from Electoral Commission donations to a named office holder (an MP, MSP, MLA,
 *    Senedd member or peer) is the same as the one page for a member of that body with that name,
 *    when every donation date falls while that member sat, and no other member of that body with
 *    that name sat at those dates.
 * 2. Pages for members of two different bodies (for example an MP who later became an MSP) are the
 *    same when the names match exactly, the parties match, the two terms do not overlap, and each
 *    body has only one member with that name.
 * Spelling variants are only ever combined under rule 1.
 *
 * Rules for organisations (individual donors with the same cleaned name and donor type are combined by
 * combineOrganisations; near matches are listed here "for review" and never combined automatically):
 * 1. Two different Companies House numbers: different.
 * 2. A page without a number whose name is the company's registered name (now or before) at
 *    Companies House, for the company the other page carries: same, inferred.
 * 3. Names that differ only in spacing or punctuation ("J.C. Bamford" / "JC Bamford"), at least one
 *    a body the Electoral Commission lists as an organisation and neither an individual: same, inferred.
 */
import { db } from "../index";
import { sql } from "drizzle-orm";
import { combinePersonInto } from "./combinePeople";
import { combineOrganisationInto, orgNameKey } from "./combineOrganisations";
import { donorNameKey } from "./nameKeys";
import { tidyKeptSlugs } from "./tidySlugs";

export type Decision = "same" | "different" | "unsure" | "grouped";
export type CheckResult = {
  entityType: "person" | "organisation";
  a: { id: number; name: string };
  b: { id: number; name: string };
  decision: Decision;
  strength: "verified" | "inferred" | null;
  reasons: string[];
  keptId?: number;
};

type FetchJson = (url: string) => Promise<any>;
const defaultFetchJson: FetchJson = async (url) => {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { accept: "application/json", "user-agent": "uk-political-tracker duplicate checker" } });
      if (r.status === 404) return null;
      if (r.ok) return await r.json();
    } catch {
      // try again
    }
    await new Promise((res) => setTimeout(res, 1000 * (i + 1)));
  }
  return null;
};

// ---------------------------------------------------------------- names

const TITLE_WORDS = new Set(["the", "rt", "hon", "right", "honourable", "mr", "mrs", "ms", "miss", "mx", "dr", "sir", "dame", "prof", "professor", "cllr", "councillor", "rev", "revd"]);
const POST_NOMINALS = new Set(["mp", "msp", "mla", "ms", "am", "kc", "qc", "obe", "cbe", "mbe", "kbe", "dbe", "pc", "frs", "cmg", "kcb", "gcb", "jp", "dl", "bem", "kcmg", "frse", "phd", "ma", "mba", "llb"]);
/** Short forms seen in official registers, mapped to one form. Only used to find pairs to check. */
const NICKNAMES: Record<string, string> = {
  ed: "edward", eddie: "edward", ted: "edward", steve: "stephen", steven: "stephen", stevie: "stephen", mike: "michael", mick: "michael",
  andy: "andrew", drew: "andrew", jim: "james", jimmy: "james", jamie: "james", tony: "anthony", antony: "anthony", chris: "christopher",
  dave: "david", tom: "thomas", tommy: "thomas", will: "william", bill: "william", billy: "william", willie: "william", liz: "elizabeth",
  beth: "elizabeth", kate: "catherine", katherine: "catherine", kathryn: "catherine", cathy: "catherine", rob: "robert", bob: "robert",
  bobby: "robert", robbie: "robert", phil: "philip", nick: "nicholas", nicky: "nicholas", pat: "patrick", jon: "jonathan", john: "john",
  dan: "daniel", danny: "daniel", sam: "samuel", ben: "benjamin", matt: "matthew", alex: "alexander", sandy: "alexander", jenny: "jennifer",
  jen: "jennifer", sue: "susan", susie: "susan", maggie: "margaret", meg: "margaret", greg: "gregory", tim: "timothy", ken: "kenneth",
  rich: "richard", rick: "richard", dick: "richard", ron: "ronald", ronnie: "ronald", gerry: "gerald", jerry: "gerald", fred: "frederick",
  harry: "henry", hal: "henry", jack: "john", johnny: "john", sean: "sean", nat: "natalie", abi: "abigail", abby: "abigail",
};

function words(name: string) {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’'`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

/** Name with titles and letters after the name taken off. "Lord", "Baroness", "Earl" stay: they are part of a peer's name. */
export function personKey(name: string): string {
  const w = words(name);
  while (w.length > 1 && TITLE_WORDS.has(w[0])) w.shift();
  while (w.length > 1 && POST_NOMINALS.has(w[w.length - 1])) w.pop();
  return w.join(" ");
}

/** Looser form used only to find pairs worth checking: short first names mapped, double letters made single. */
export function personVariantKey(name: string): string {
  const w = personKey(name).split(" ");
  if (w.length > 1 && NICKNAMES[w[0]]) w[0] = NICKNAMES[w[0]];
  return w.map((x) => x.replace(/(.)\1+/g, "$1")).join(" ");
}

/** Organisation name with all spaces taken out (after the strict key): "J C B" and "JCB" agree. */
export function orgCompactKey(name: string): string {
  return orgNameKey(name).replace(/ /g, "");
}

// ---------------------------------------------------------------- parties

export function partyFamily(p: string | null | undefined): string | null {
  if (!p) return null;
  const s = p.toLowerCase().replace(/\(co-op\)|co-operative|and co-operative/g, "").replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return null;
  if (/scottish national|^snp\b/.test(s)) return "snp";
  if (/labour/.test(s) && !/social democratic/.test(s)) return "labour";
  if (/conservative|unionist party$/.test(s) && !/ulster|democratic unionist|traditional/.test(s)) return "conservative";
  if (/liberal democrat/.test(s)) return "libdem";
  if (/green/.test(s)) return "green";
  if (/democratic unionist|^dup\b/.test(s)) return "dup";
  if (/sinn f/.test(s)) return "sf";
  if (/ulster unionist/.test(s)) return "uup";
  if (/social democratic and labour|sdlp/.test(s)) return "sdlp";
  if (/alliance/.test(s)) return "alliance";
  if (/traditional unionist/.test(s)) return "tuv";
  if (/plaid/.test(s)) return "plaid";
  if (/reform/.test(s)) return "reform";
  if (/alba/.test(s)) return "alba";
  if (/independent|no party/.test(s)) return "independent";
  return s;
}

// ---------------------------------------------------------------- bodies and terms

type Body = "commons" | "lords" | "holyrood" | "stormont" | "senedd";
const BODY_WORDS: Record<Body, { member: string; house: string }> = {
  commons: { member: "MP", house: "the House of Commons" },
  lords: { member: "member of the House of Lords", house: "the House of Lords" },
  holyrood: { member: "MSP", house: "the Scottish Parliament" },
  stormont: { member: "Member of the Northern Ireland Assembly", house: "the Northern Ireland Assembly" },
  senedd: { member: "Member of the Senedd", house: "the Senedd" },
};

function bodyFromDoneeType(t: string): Body | null {
  const s = t.toLowerCase();
  if (s.startsWith("mp ") || s === "mp" || s.includes("member of parliament")) return "commons";
  if (s.startsWith("msp") || s.includes("scottish parliament")) return "holyrood";
  if (s.startsWith("mla") || s.includes("northern ireland")) return "stormont";
  if (s.includes("senedd") || s.includes("welsh") || s.startsWith("am ")) return "senedd";
  if (s.includes("lords") || s === "peer") return "lords";
  return null;
}

function bodyFromChamber(c: string | null): Body | null {
  if (!c) return null;
  if (/commons/i.test(c)) return "commons";
  if (/lords/i.test(c)) return "lords";
  if (/scottish/i.test(c)) return "holyrood";
  if (/northern ireland/i.test(c)) return "stormont";
  if (/senedd|welsh/i.test(c)) return "senedd";
  return null;
}

type Term = { from: string | null; to: string | null };
type Facts = {
  id: number;
  name: string;
  key: string;
  variant: string;
  party: string | null;
  body: Body | null;
  mid: number | null;
  scotId: string | null;
  niId: string | null;
  /** Terms in `body`, when known. */
  terms: Term[] | null;
  /** Electoral Commission donations to this page, by office named. */
  ec: Map<Body, { first: string; last: string; n: number }>;
  ecOther: string[];
  /** Every role the Electoral Commission names for donations to this page, with first and last dates. */
  ecRoles: Map<string, { first: string; last: string; n: number }>;
  recs: number;
};

const day = (d: string | null) => (d ? d.slice(0, 10) : null);
const fmt = (d: string | null) => {
  if (!d) return "now";
  const x = new Date(d.slice(0, 10) + "T00:00:00Z");
  return x.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
};
const termText = (ts: Term[]) => [...ts].sort((a, b) => String(a.from ?? "").localeCompare(String(b.from ?? ""))).map((t) => `${fmt(t.from)} to ${t.to ? fmt(t.to) : "now"}`).join("; ");

/** Did they sit on this date? Donations are often reported a little after a term ends, so 120 days are allowed. */
function satOn(ts: Term[], date: string): boolean {
  const d = Date.parse(date.slice(0, 10));
  return ts.some((t) => {
    const a = t.from ? Date.parse(t.from.slice(0, 10)) - 31 * 864e5 : -Infinity;
    const b = t.to ? Date.parse(t.to.slice(0, 10)) + 120 * 864e5 : Infinity;
    return d >= a && d <= b;
  });
}
/** Days two lists of terms overlap. Someone moving from one body to another often holds both seats for a few weeks. */
function overlapDays(a: Term[], b: Term[]): number {
  let most = 0;
  for (const x of a)
    for (const y of b) {
      const a1 = x.from ? Date.parse(x.from) : -Infinity;
      const a2 = x.to ? Date.parse(x.to) : Date.now();
      const b1 = y.from ? Date.parse(y.from) : -Infinity;
      const b2 = y.to ? Date.parse(y.to) : Date.now();
      const d = (Math.min(a2, b2) - Math.max(a1, b1)) / 864e5;
      if (d > most) most = d;
    }
  return most;
}
const SWITCH_DAYS = 90;
/** The last day two lists of terms both cover, or null when they never overlap. */
function latestOverlapEnd(a: Term[], b: Term[]): string | null {
  let best: string | null = null;
  for (const x of a)
    for (const y of b) {
      const s1 = [x.from ?? "0000", y.from ?? "0000"].sort()[1];
      const e1 = [x.to ?? "9999", y.to ?? "9999"].sort()[0];
      if (s1 < e1 && (!best || e1 > best)) best = e1;
    }
  return best === "9999" ? new Date().toISOString().slice(0, 10) : best;
}

// ---------------------------------------------------------------- official lookups

class Lookups {
  private west = new Map<number, { terms: Term[]; parties: string[]; house: Body | null } | null>();
  private scot: Map<string, { terms: Term[]; parties: string[] }> | null = null;
  constructor(private fetchJson: FetchJson) {}

  async westminster(mid: number) {
    if (this.west.has(mid)) return this.west.get(mid)!;
    const bio = await this.fetchJson(`https://members-api.parliament.uk/api/Members/${mid}/Biography`);
    let out: { terms: Term[]; parties: string[]; house: Body | null } | null = null;
    if (bio?.value) {
      const hm = (bio.value.houseMemberships ?? []) as { house: number; startDate: string | null; endDate: string | null }[];
      const house: Body | null = hm.some((h) => h.house === 1) ? "commons" : hm.some((h) => h.house === 2) ? "lords" : null;
      out = {
        house,
        terms: hm.filter((h) => (house === "commons" ? h.house === 1 : h.house === 2)).map((h) => ({ from: day(h.startDate), to: day(h.endDate) })),
        parties: ((bio.value.partyAffiliations ?? []) as { name: string }[]).map((p) => p.name).filter(Boolean),
      };
    }
    this.west.set(mid, out);
    return out;
  }

  private westByName = new Map<string, { id: number; name: string }[] | null>();
  /** Every UK Parliament member, past or present, whose name (titles ignored) is exactly this. */
  async westminsterNamed(name: string) {
    const k = personKey(name);
    if (this.westByName.has(k)) return this.westByName.get(k)!;
    const out: { id: number; name: string }[] = [];
    let ok = true;
    for (let skip = 0; skip < 100; skip += 20) {
      const r = await this.fetchJson(`https://members-api.parliament.uk/api/Members/Search?Name=${encodeURIComponent(k)}&skip=${skip}&take=20`);
      if (!r) {
        ok = false;
        break;
      }
      for (const it of (r.items ?? []) as any[]) {
        const v = it.value;
        if (v && personKey(String(v.nameDisplayAs ?? "")) === k) out.push({ id: Number(v.id), name: String(v.nameDisplayAs) });
      }
      if (skip + 20 >= Number(r.totalResults ?? 0)) break;
    }
    this.westByName.set(k, ok ? out : null);
    return ok ? out : null;
  }

  private scotNames: Map<string, string[]> | null = null;
  /** Every MSP, past or present, whose name (titles ignored) is exactly this: their Scottish Parliament person numbers. */
  async scottishNamed(name: string) {
    if (!this.scotNames) {
      const r = await this.fetchJson("https://data.parliament.scot/api/members");
      if (!r) return null;
      this.scotNames = new Map();
      for (const m of r as any[]) {
        const [sur, first] = String(m.ParliamentaryName ?? "").split(",").map((x: string) => x.trim());
        const full = personKey(`${m.PreferredName || first || ""} ${sur ?? ""}`);
        this.scotNames.set(full, [...(this.scotNames.get(full) ?? []), String(m.PersonID)]);
      }
    }
    return this.scotNames.get(personKey(name)) ?? [];
  }

  async scottish(personId: string) {
    if (!this.scot) {
      this.scot = new Map();
      const [mp, parties] = await Promise.all([
        this.fetchJson("https://data.parliament.scot/api/memberparties"),
        this.fetchJson("https://data.parliament.scot/api/parties"),
      ]);
      const pn = new Map<number, string>(((parties ?? []) as any[]).map((p) => [Number(p.ID), String(p.ActualName ?? p.PreferredName ?? "")]));
      for (const r of (mp ?? []) as any[]) {
        const k = String(r.PersonID);
        const e = this.scot.get(k) ?? { terms: [], parties: [] };
        e.terms.push({ from: day(r.ValidFromDate), to: day(r.ValidUntilDate) });
        const name = pn.get(Number(r.PartyID));
        if (name && !e.parties.includes(name)) e.parties.push(name);
        this.scot.set(k, e);
      }
    }
    return this.scot.get(personId) ?? null;
  }
}

// ---------------------------------------------------------------- loading

async function loadPeople(): Promise<Facts[]> {
  const rows = (await db.execute(sql`
    select p.id, p.name, p.party, p.chamber, p.parliament_member_id mid,
      (select identity_value from entity_identities ei where ei.entity_type = 'person' and ei.entity_id = p.id and ei.identity_type = 'scottish_parliament_person_id' limit 1) scot,
      (select identity_value from entity_identities ei where ei.entity_type = 'person' and ei.entity_id = p.id and ei.identity_type = 'ni_assembly_person_id' limit 1) ni,
      (select count(*) from records r where r.person_id = p.id)::int recs
    from people p
    where not exists (select 1 from person_combines c where c.merged_id = p.id and c.undone_at is null)`)).rows as any[];
  return rows.map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    key: personKey(String(r.name)),
    variant: personVariantKey(String(r.name)),
    party: r.party ?? null,
    body: bodyFromChamber(r.chamber),
    mid: r.mid == null ? null : Number(r.mid),
    scotId: r.scot ?? null,
    niId: r.ni ?? null,
    terms: null,
    ec: new Map(),
    ecOther: [],
    ecRoles: new Map(),
    recs: Number(r.recs),
  }));
}

async function loadEcFacts(people: Facts[]) {
  const ids = people.map((p) => p.id);
  if (!ids.length) return;
  const byId = new Map(people.map((p) => [p.id, p]));
  for (let i = 0; i < ids.length; i += 2000) {
    const part = ids.slice(i, i + 2000);
    const rows = (await db.execute(sql`
      select r.person_id, r.date, substring(sr.raw_data from '"RegulatedDoneeType":"([^"]*)"') t
      from records r join source_records_raw sr on sr.id = r.raw_source_row_id
      where r.person_id in (${sql.join(part.map((x) => sql`${x}`), sql`, `)}) and sr.raw_data like '%RegulatedDoneeType%'`)).rows as any[];
    for (const r of rows) {
      const p = byId.get(Number(r.person_id));
      if (!p || !r.t || !r.date) continue;
      const b = bodyFromDoneeType(String(r.t));
      const d = new Date(r.date).toISOString().slice(0, 10);
      const role = p.ecRoles.get(String(r.t)) ?? { first: d, last: d, n: 0 };
      if (d < role.first) role.first = d;
      if (d > role.last) role.last = d;
      role.n++;
      p.ecRoles.set(String(r.t), role);
      if (!b) {
        if (!p.ecOther.includes(String(r.t))) p.ecOther.push(String(r.t));
        continue;
      }
      const e = p.ec.get(b) ?? { first: d, last: d, n: 0 };
      if (d < e.first) e.first = d;
      if (d > e.last) e.last = d;
      e.n++;
      p.ec.set(b, e);
    }
  }
}

async function fillTerms(p: Facts, L: Lookups) {
  if (p.terms) return;
  if (p.mid != null) {
    const w = await L.westminster(p.mid);
    if (w) {
      p.terms = w.terms;
      if (!p.body && w.house) p.body = w.house;
      if (w.parties.length) p.party = p.party ?? w.parties[w.parties.length - 1];
      (p as any).allParties = w.parties;
    }
  } else if (p.scotId) {
    const s = await L.scottish(p.scotId);
    if (s) {
      p.terms = s.terms;
      p.body = p.body ?? "holyrood";
      (p as any).allParties = s.parties;
    }
  }
}

const partiesOf = (p: Facts): string[] => ((p as any).allParties as string[] | undefined) ?? (p.party ? [p.party] : []);

// ---------------------------------------------------------------- deciding (people)

function officeHolder(p: Facts) {
  return p.body != null && (p.mid != null || p.scotId != null || p.niId != null);
}

async function decidePeople(a: Facts, b: Facts, all: Facts[], L: Lookups): Promise<Omit<CheckResult, "entityType" | "a" | "b">> {
  if (a.mid != null && b.mid != null && a.mid !== b.mid) {
    return { decision: "different", strength: "verified", reasons: [`UK Parliament lists two members: number ${a.mid} and number ${b.mid}.`] };
  }
  if (a.scotId && b.scotId && a.scotId !== b.scotId) {
    return { decision: "different", strength: "verified", reasons: [`The Scottish Parliament lists two people: numbers ${a.scotId} and ${b.scotId}.`] };
  }
  if (a.niId && b.niId && a.niId !== b.niId) {
    return { decision: "different", strength: "verified", reasons: [`The Northern Ireland Assembly lists two people: numbers ${a.niId} and ${b.niId}.`] };
  }
  await fillTerms(a, L);
  await fillTerms(b, L);

  // Rule 1: a page made from Electoral Commission donations to an office holder, and a member of that body.
  for (const [donee, holder] of [
    [a, b],
    [b, a],
  ] as const) {
    if (officeHolder(donee) || !donee.ec.size || !officeHolder(holder) || !holder.body) continue;
    const ec = donee.ec.get(holder.body);
    if (!ec) continue;
    const w = BODY_WORDS[holder.body];
    const reasons = [
      `The Electoral Commission lists ${ec.n} donation${ec.n === 1 ? "" : "s"} to “${donee.name}” as ${/^[aeiou]/i.test(w.member) || w.member === "MP" || w.member === "MSP" ? "an" : "a"} ${w.member}, from ${fmt(ec.first)} to ${fmt(ec.last)}.`,
    ];
    if (donee.ec.size > 1 || donee.ecOther.length) continue; // several roles: rule 3 weighs them all
    if (!holder.terms?.length) {
      if (holder.body === "stormont" && holder.niId) {
        reasons.push(`The Northern Ireland Assembly lists “${holder.name}” as a current member (person ${holder.niId}). Its open data does not give start dates, so the dates could not be compared.`);
      } else {
        return { decision: "unsure", strength: null, reasons: [...reasons, `The dates “${holder.name}” sat in ${w.house} could not be found, so they could not be compared.`] };
      }
    } else {
      if (!satOn(holder.terms, ec.first) || !satOn(holder.terms, ec.last)) {
        return { decision: "unsure", strength: null, reasons: [...reasons, `“${holder.name}” sat in ${w.house} ${termText(holder.terms)}, which does not cover all of those dates.`] };
      }
      reasons.push(`${holder.body === "commons" || holder.body === "lords" ? `UK Parliament lists “${holder.name}” (member ${holder.mid})` : `The Scottish Parliament lists “${holder.name}” (person ${holder.scotId})`} as sitting in ${w.house} ${termText(holder.terms)}.`);
    }
    // No other member of that body with this name (or spelling variant) who sat then.
    const rivals = all.filter((o) => o.id !== holder.id && o.id !== donee.id && o.body === holder.body && officeHolder(o) && o.variant === donee.variant);
    for (const r of rivals) await fillTerms(r, L);
    const clash = rivals.filter((r) => !r.terms?.length || (satOn(r.terms, ec.first) || satOn(r.terms, ec.last)));
    if (clash.length) {
      return { decision: "unsure", strength: null, reasons: [...reasons, `Another member of ${w.house} with that name (${clash.map((c) => `“${c.name}”`).join(", ")}) may also have sat then.`] };
    }
    if (rivals.length) reasons.push(`The other member${rivals.length === 1 ? "" : "s"} of ${w.house} with that name did not sit at those dates.`);
    else reasons.push(`No other member of ${w.house} on this site has that name.`);
    if (donee.key !== holder.key) reasons.push(`The names are written differently (“${donee.name}” / “${holder.name}”); the dates and the office are what match.`);
    return { decision: "same", strength: "inferred", reasons, keptId: holder.id };
  }

  // Rule 2: members of two different bodies (e.g. an MP who later became an MSP).
  if (officeHolder(a) && officeHolder(b) && a.body && b.body && a.body !== b.body) {
    const reasons: string[] = [];
    const sideText = (p: Facts) =>
      `${p.mid != null ? `UK Parliament lists “${p.name}” (member ${p.mid})` : p.scotId ? `The Scottish Parliament lists “${p.name}” (person ${p.scotId})` : `The Northern Ireland Assembly lists “${p.name}” (person ${p.niId})`} in ${BODY_WORDS[p.body!].house}${p.terms?.length ? `, ${termText(p.terms)}` : ""}${partiesOf(p).length ? `, party: ${partiesOf(p).join(", then ")}` : ""}.`;
    reasons.push(sideText(a), sideText(b));
    const fa = new Set(partiesOf(a).map(partyFamily).filter(Boolean));
    const fb = new Set(partiesOf(b).map(partyFamily).filter(Boolean));
    if (!fa.size || !fb.size) return { decision: "unsure", strength: null, reasons: [...reasons, "The party of one of them could not be found."] };
    const sameParty = [...fa].some((x) => fb.has(x));
    if (sameParty && a.key !== b.key) return { decision: "unsure", strength: null, reasons: [...reasons, "The names are not written the same way."] };
    if (![...fa].some((x) => fb.has(x))) {
      const now = (p: Facts) => !!p.terms?.some((t) => !t.to) || (p.body === "stormont" && !!p.niId);
      if (a.key !== b.key || (now(a) && now(b))) {
        return {
          decision: "different",
          strength: "inferred",
          reasons: [...reasons, a.key !== b.key ? "The names are written differently and they are listed under different parties, so the records point to two people." : "They are listed under different parties and both sit now, so the records point to two people."],
        };
      }
      return { decision: "unsure", strength: null, reasons: [...reasons, "They are listed under different parties."] };
    }
    let timing: string;
    const ni = [a, b].find((p) => p.body === "stormont" && !p.terms?.length && p.niId);
    const other = ni === a ? b : a;
    if (ni && other.terms?.length) {
      // The Assembly's open data lists current members only, without start dates.
      if (other.terms.some((t) => !t.to)) return { decision: "unsure", strength: null, reasons: [...reasons, "Both are listed as sitting now, so the dates do not help tell them apart."] };
      timing = `${other.name}'s term in ${BODY_WORDS[other.body!].house} has ended, and the Northern Ireland Assembly lists “${ni.name}” as a current member.`;
    } else {
      if (!a.terms?.length || !b.terms?.length) return { decision: "unsure", strength: null, reasons: [...reasons, "The dates one of them sat could not be found."] };
      const days = overlapDays(a.terms, b.terms);
      const lastShared = latestOverlapEnd(a.terms, b.terms);
      if (days > SWITCH_DAYS && lastShared && lastShared < "2017-01-01") {
        timing = `Their terms overlap until ${fmt(lastShared)}; before 2017 a member could hold a Westminster and a devolved seat at the same time.`;
      } else if (days > SWITCH_DAYS) return { decision: "unsure", strength: null, reasons: [...reasons, "They sat at the same time for more than a few weeks, so the dates do not help tell them apart."] };
      else timing = days > 0 ? `The two terms overlap by only ${Math.round(days)} days, as happens when someone moves from one body to the other.` : "One term ended before the other began.";
    }
    for (const p of [a, b]) {
      const others = all.filter((o) => o.id !== a.id && o.id !== b.id && o.body === p.body && o.key === p.key);
      if (others.length) return { decision: "unsure", strength: null, reasons: [...reasons, `${BODY_WORDS[p.body!].house.replace(/^the/, "The")} has more than one member with this name.`] };
    }
    reasons.push(`The names and parties match. ${timing} Each body has only one member with this name.`);
    const kept = a.mid != null ? a : b.mid != null ? b : a.recs >= b.recs ? a : b;
    return { decision: "same", strength: "inferred", reasons, keptId: kept.id };
  }

  // Rule 3: Electoral Commission donations to a named person, and the one member who fits.
  for (const [donee, holder] of [
    [a, b],
    [b, a],
  ] as const) {
    if (officeHolder(donee) || !donee.ecRoles.size || !officeHolder(holder) || !holder.body) continue;
    const r3 = await ruleNameRoleDates(donee, holder, all, L);
    if (r3) return r3;
  }

  // Two pages in the same body without numbers to compare, or two donation pages.
  if (!officeHolder(a) && !officeHolder(b)) {
    return { decision: "unsure", strength: null, reasons: ["Neither page is linked to an official member number, so there is nothing official to compare."] };
  }
  const why: string[] = [];
  for (const p of [a, b]) {
    if (!officeHolder(p)) {
      why.push(
        p.ec.size || p.ecOther.length
          ? `“${p.name}” comes from Electoral Commission donations to ${[...[...p.ec.keys()].map((x) => `${/^[aeiou]|^M[PS]/i.test(BODY_WORDS[x].member) ? "an" : "a"} ${BODY_WORDS[x].member}`), ...p.ecOther.map((x) => `“${x}”`)].join(", ")}, which does not match the other page's office.`
          : `“${p.name}” is not linked to an official member number.`,
      );
    }
  }
  return { decision: "unsure", strength: null, reasons: why.length ? why : ["The records do not settle it."] };
}

/** Roles the Electoral Commission names that do not need a seat in a parliament. */
const SEAT_ROLE = (role: string) => bodyFromDoneeType(role);

function roleText(role: string, r: { first: string; last: string; n: number }) {
  const b = SEAT_ROLE(role);
  const what = b ? BODY_WORDS[b].member : `“${role}”`;
  return `${r.n} as ${b && /^(MP|MSP|a|e|i|o|u)/i.test(what) ? "an" : "a"} ${what} (${r.first === r.last ? fmt(r.first) : `${fmt(r.first)} to ${fmt(r.last)}`})`;
}

/**
 * Rule 3. A page made only from Electoral Commission donations to a named person. The Commission
 * gives no member number, but it gives the role (MP, MSP, party member, mayor, candidate…) and dates.
 * Every member past or present of UK Parliament (and of the Scottish Parliament) with that name is
 * looked up. The page is combined with one of them only when exactly one fits every role and date:
 * a role that needs a seat (MP, MSP…) needs them to have sat in that body on those dates; any other
 * role needs the dates to fall no more than five years before they first sat.
 */
async function ruleNameRoleDates(donee: Facts, holder: Facts, all: Facts[], L: Lookups): Promise<Omit<CheckResult, "entityType" | "a" | "b"> | null> {
  if (donee.variant !== holder.variant) return null;
  const roles = [...donee.ecRoles.entries()];
  const reasons = [`The Electoral Commission lists donations to “${donee.name}”: ${roles.map(([k, v]) => roleText(k, v)).join("; ")}. It gives no member number.`];

  // Everyone who could be this person: members on this site with the same name, and every UK
  // Parliament or Scottish Parliament member past or present with that name.
  const cands = new Map<string, Facts>();
  for (const o of all) if (o.id !== donee.id && officeHolder(o) && o.variant === donee.variant) cands.set(`p${o.id}`, o);
  const names = [...new Set([donee.name, holder.name])];
  for (const n of names) {
    const w = await L.westminsterNamed(n);
    if (w == null) return { decision: "unsure", strength: null, reasons: [...reasons, "UK Parliament's member list could not be searched this time."] };
    for (const m of w) {
      if ([...cands.values()].some((c) => c.mid === m.id)) continue;
      // A member not on this site: looked up so their dates can be compared.
      cands.set(`w${m.id}`, { ...blankFacts(m.name), mid: m.id, body: null });
    }
    const sc = await L.scottishNamed(n);
    for (const id of sc ?? []) if (![...cands.values()].some((c) => c.scotId === id)) cands.set(`s${id}`, { ...blankFacts(n), scotId: id, body: "holyrood" });
  }
  for (const c of cands.values()) await fillTerms(c, L);

  const firstStart = (c: Facts) => (c.terms ?? []).map((t) => t.from).filter(Boolean).sort()[0] ?? null;
  const fits = (c: Facts): string | null => {
    for (const [role, r] of roles) {
      const b = SEAT_ROLE(role);
      if (b) {
        if (c.body !== b) return `is not listed as ${b === "commons" ? "an MP" : `a ${BODY_WORDS[b].member}`}`;
        if (c.body === "stormont" && !c.terms?.length) continue; // current members only, no dates
        if (!c.terms?.length || !satOn(c.terms, r.first) || !satOn(c.terms, r.last)) return `did not sit in ${BODY_WORDS[b].house} on those dates`;
      } else {
        const f = firstStart(c);
        if (f && Date.parse(r.first) < Date.parse(f) - 5 * 365 * 864e5) return `first sat in ${f.slice(0, 4)}, more than five years after the first donation`;
      }
    }
    return null;
  };
  const ok: Facts[] = [];
  const not: string[] = [];
  for (const c of cands.values()) {
    const why = fits(c);
    const label = c.mid != null ? `UK Parliament member ${c.mid}` : c.scotId ? `Scottish Parliament person ${c.scotId}` : `Northern Ireland Assembly person ${c.niId}`;
    if (why) not.push(`${label} ${why}`);
    else ok.push(c);
  }
  const labelOf = (c: Facts) => (c.mid != null ? `UK Parliament member ${c.mid}` : c.scotId ? `Scottish Parliament person ${c.scotId}` : `Northern Ireland Assembly person ${c.niId}`);
  if (ok.length === 1 && ok[0] !== holder) {
    if (ok[0].id > 0) return null; // another page on this site fits: decided with that page
    return {
      decision: "different",
      strength: "inferred",
      reasons: [...reasons, `Only ${labelOf(ok[0])}, who has no page here yet, fits every role and date. This page (${labelOf(holder)}) ${fits(holder) ?? "does not"}.`],
    };
  }
  if (ok.length !== 1) {
    const n = cands.size;
    return {
      decision: "unsure",
      strength: null,
      reasons: [
        ...reasons,
        ok.length > 1
          ? `${ok.length} members with that name fit those roles and dates, so the records do not say which one it is.`
          : `None of the ${n} member${n === 1 ? "" : "s"} with that name fits every role and date${not.length ? ` (${not.join("; ")})` : ""}.`,
      ],
    };
  }
  const label = holder.mid != null ? `UK Parliament member ${holder.mid}` : holder.scotId ? `Scottish Parliament person ${holder.scotId}` : `Northern Ireland Assembly person ${holder.niId}`;
  reasons.push(
    cands.size === 1
      ? `UK Parliament and the Scottish Parliament list only one member, past or present, named “${holder.name}”: ${label}${holder.terms?.length ? `, who sat ${termText(holder.terms)}` : ""}.`
      : `Of the ${cands.size} members, past or present, with that name, only ${label} fits every role and date${holder.terms?.length ? ` (sat ${termText(holder.terms)})` : ""}. The others: ${not.join("; ")}.`,
  );
  if (donee.key !== holder.key) reasons.push(`The names are written differently (“${donee.name}” / “${holder.name}”).`);
  reasons.push("This rests on the name, the roles and the dates, not on a shared number.");
  return { decision: "same", strength: "inferred", reasons, keptId: holder.id };
}

function blankFacts(name: string): Facts {
  return {
    id: -1,
    name,
    key: personKey(name),
    variant: personVariantKey(name),
    party: null,
    body: null,
    mid: null,
    scotId: null,
    niId: null,
    terms: null,
    ec: new Map(),
    ecOther: [],
    ecRoles: new Map(),
    recs: 0,
  };
}

// ---------------------------------------------------------------- deciding (organisations)

type Org = { id: number; name: string; org_type: string | null; ch: string | null; recs: number; chNames: string[] };
const INDIVIDUAL = /individual|impermissible/i;
const BODY = /company|union|party|public|association|society|partnership|trust|third party|other|limited|plc|charity/i;

function decideOrgs(a: Org, b: Org): Omit<CheckResult, "entityType" | "a" | "b"> {
  if (a.ch && b.ch && a.ch !== b.ch) {
    return { decision: "different", strength: "verified", reasons: [`Companies House lists two companies: ${a.ch} and ${b.ch}.`] };
  }
  for (const [withCh, without] of [
    [a, b],
    [b, a],
  ] as const) {
    if (!withCh.ch || without.ch) continue;
    const hit = withCh.chNames.find((n) => orgNameKey(n) === orgNameKey(without.name) || orgCompactKey(n) === orgCompactKey(without.name));
    if (hit) {
      return {
        decision: "same",
        strength: "inferred",
        reasons: [`“${without.name}” matches the name Companies House has${hit === withCh.chNames[0] ? "" : " had"} for company ${withCh.ch} (“${hit}”), which is the company on the other page.`, "No company number is given on the first page, so this is a name match to an official record."],
        keptId: withCh.id,
      };
    }
  }
  const types = [a.org_type, b.org_type].map((t) => t ?? "");
  if (types.some((t) => INDIVIDUAL.test(t))) {
    // Exact matches (same cleaned name and same donor type) are combined by the combine step.
    // Anything left here is a near match: listed for a person to review, never combined automatically.
    const near =
      donorNameKey(a.name) === donorNameKey(b.name)
        ? `The names are the same once capitals, punctuation and titles are ignored (“${a.name}” / “${b.name}”)`
        : personVariantKey(donorNameKey(a.name)) === personVariantKey(donorNameKey(b.name))
          ? `The names differ only by a short first name or a doubled letter (“${a.name}” / “${b.name}”)`
          : `The names are close (“${a.name}” / “${b.name}”)`;
    const why = types.every((t) => INDIVIDUAL.test(t))
      ? types[0]!.toLowerCase() === types[1]!.toLowerCase()
        ? donorNameKey(a.name) === donorNameKey(b.name)
          ? "but the name is a single word or looks like a body's name, so it is not matched on its own."
          : "and the donor type is the same, but the names are not exactly the same."
        : `but the Electoral Commission gives different donor types (${types[0]} / ${types[1]}).`
      : types.some((t) => !t)
        ? "but one page has no donor type (its source does not give one), so the types cannot be compared."
        : `but one page is an individual donor and the other is listed as “${types.find((t) => !INDIVIDUAL.test(t))}”.`;
    return {
      decision: "unsure",
      strength: null,
      reasons: [`For review: ${near}, ${why}`, "Near matches are never combined automatically. A person needs to check them."],
    };
  }
  const companyWord = /\b(ltd|limited|plc|llp|lp|group|holdings|services|council|association|trust|foundation|union|party|society)\b/i;
  // Capitals or full stops in a short form ("J.P. Morgan", "Make UK") mark a body's name, not a person's.
  const bodyMark = (n: string) => companyWord.test(n) || /\b[A-Z]{2,}\b|\b[A-Z]\.[A-Z]\.|[a-z][A-Z]{2}/.test(n);
  if (orgCompactKey(a.name) === orgCompactKey(b.name) && (types.some((t) => BODY.test(t)) || bodyMark(a.name) || bodyMark(b.name))) {
    const kept = a.ch ? a : b.ch ? b : a.recs >= b.recs ? a : b;
    return {
      decision: "same",
      strength: "inferred",
      reasons: [
        orgNameKey(a.name) === orgNameKey(b.name)
          ? `The names are the same once capitals, “The”, Ltd/Limited and punctuation are ignored (“${a.name}” / “${b.name}”), and neither is listed as an individual.`
          : `The names differ only in spacing or punctuation (“${a.name}” / “${b.name}”), and neither is listed as an individual.`,
      ],
      keptId: kept.id,
    };
  }
  if (/ nhs /i.test(` ${a.name} `) !== / nhs /i.test(` ${b.name} `)) {
    return {
      decision: "unsure",
      strength: null,
      reasons: [
        `For review: the names differ only by “NHS Trust” / “NHS Foundation Trust” or “Hospital” (“${a.name}” / “${b.name}”). A hospital and the NHS trust that runs it are often written either way.`,
        "No official number links the two pages, so they are never combined automatically. A person needs to check them.",
      ],
    };
  }
  return { decision: "unsure", strength: null, reasons: ["The names are close, but no official record links the two pages."] };
}

async function loadOrgs(): Promise<Org[]> {
  const rows = (await db.execute(sql`
    select o.id, o.name, o.org_type, nullif(upper(trim(o.companies_house_id)), '') ch,
      (select count(*) from records r where r.organisation_id = o.id or r.recipient_organisation_id = o.id)::int recs,
      cc.profile_json->>'company_name' ch_name,
      (select coalesce(jsonb_agg(x->>'name'), '[]'::jsonb) from jsonb_array_elements(coalesce(cc.profile_json->'previous_company_names', '[]'::jsonb)) x) ch_prev
    from organisations o
    left join ch_company_cache cc on cc.company_number = nullif(upper(trim(o.companies_house_id)), '')
    where not exists (select 1 from organisation_combines c where c.merged_id = o.id and c.undone_at is null)`)).rows as any[];
  return rows.map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    org_type: r.org_type ?? null,
    ch: r.ch ?? null,
    recs: Number(r.recs),
    chNames: [r.ch_name, ...((r.ch_prev as string[] | null) ?? [])].filter(Boolean),
  }));
}

// ---------------------------------------------------------------- running

export type DuplicateCheckSummary = {
  people: Record<Decision, number> & { combined: number; failed: number };
  organisations: Record<Decision, number> & { combined: number; failed: number };
};

export async function runDuplicateCheck(opts: { dryRun?: boolean; log?: (s: string) => void; fetchJson?: FetchJson; only?: "people" | "organisations" } = {}) {
  const log = opts.log ?? (() => {});
  const L = new Lookups(opts.fetchJson ?? defaultFetchJson);
  const results: CheckResult[] = [];
  const summary: DuplicateCheckSummary = {
    people: { same: 0, different: 0, unsure: 0, grouped: 0, combined: 0, failed: 0 },
    organisations: { same: 0, different: 0, unsure: 0, grouped: 0, combined: 0, failed: 0 },
  };
  const undone = new Set(
    ((await db.execute(sql`
      select 'person' t, least(kept_id, merged_id) lo, greatest(kept_id, merged_id) hi from person_combines where undone_at is not null and undone_by <> 'reselect'
      union all select 'organisation', least(kept_id, merged_id), greatest(kept_id, merged_id) from organisation_combines where undone_at is not null and undone_by <> 'reselect'
      union all select 'organisation', org_id_low, org_id_high from organisation_combine_blocks`)).rows as any[]).map((r) => `${r.t}:${r.lo}-${r.hi}`),
  );

  if (opts.only !== "organisations") {
    const people = await loadPeople();
    await loadEcFacts(people);
    const groups = new Map<string, Facts[]>();
    for (const p of people) {
      if (p.variant.length < 5 || !p.variant.includes(" ")) continue;
      (groups.get(p.variant) ?? groups.set(p.variant, []).get(p.variant)!).push(p);
    }
    const gone = new Set<number>();
    for (const [, g] of groups) {
      if (g.length < 2 || g.length > 12) continue;
      for (let i = 0; i < g.length; i++)
        for (let j = i + 1; j < g.length; j++) {
          const [a, b] = g[i].id < g[j].id ? [g[i], g[j]] : [g[j], g[i]];
          if (gone.has(a.id) || gone.has(b.id)) continue;
          let d: Omit<CheckResult, "entityType" | "a" | "b">;
          if (undone.has(`person:${a.id}-${b.id}`)) d = { decision: "different", strength: null, reasons: ["An admin took these pages apart before, so they are kept apart."] };
          else d = await decidePeople(a, b, people, L);
          results.push({ entityType: "person", a: { id: a.id, name: a.name }, b: { id: b.id, name: b.name }, ...d });
          summary.people[d.decision]++;
          if (d.decision === "same" && d.keptId) gone.add(d.keptId === a.id ? b.id : a.id);
        }
    }
  }

  // A page combined with one member is not the same as another member it was first compared with.
  const keptOf = new Map<number, { id: number; name: string }>();
  for (const r of results) if (r.entityType === "person" && r.decision === "same" && r.keptId) {
    const kept = r.keptId === r.a.id ? r.a : r.b;
    keptOf.set(r.keptId === r.a.id ? r.b.id : r.a.id, kept);
  }
  for (const r of results) {
    if (r.entityType !== "person" || r.decision !== "unsure") continue;
    for (const [m, o] of [
      [r.a, r.b],
      [r.b, r.a],
    ] as const) {
      const k = keptOf.get(m.id);
      if (!k || k.id === o.id) continue;
      summary.people.unsure--;
      summary.people.different++;
      r.decision = "different";
      r.strength = "inferred";
      r.reasons = [`“${m.name}” was matched to “${k.name}” (see that check), so it is not this page.`];
      break;
    }
  }

  if (opts.only !== "people") {
    const orgs = await loadOrgs();
    const groups = new Map<string, Org[]>();
    for (const o of orgs) {
      const k = orgCompactKey(o.name);
      if (k.length < 5) continue;
      (groups.get(k) ?? groups.set(k, []).get(k)!).push(o);
    }
    // Pages without a number whose name matches a Companies House name held by another page.
    const byChName = new Map<string, Org[]>();
    for (const o of orgs) for (const n of o.chNames) (byChName.get(orgCompactKey(n)) ?? byChName.set(orgCompactKey(n), []).get(orgCompactKey(n))!).push(o);
    const seen = new Set<string>();
    const pairs: [Org, Org][] = [];
    const addPair = (x: Org, y: Org) => {
      if (x.id === y.id) return;
      const [a, b] = x.id < y.id ? [x, y] : [y, x];
      const k = `${a.id}-${b.id}`;
      if (seen.has(k)) return;
      seen.add(k);
      pairs.push([a, b]);
    };
    for (const [, g] of groups) {
      if (g.length < 2 || g.length > 12) continue;
      // Pairs the strict same-name rule already handles are left to it, unless an individual is involved.
      for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) if (orgNameKey(g[i].name) !== orgNameKey(g[j].name) || g[i].ch !== g[j].ch) addPair(g[i], g[j]);
    }
    for (const o of orgs) {
      if (o.ch) continue;
      for (const h of byChName.get(orgCompactKey(o.name)) ?? []) addPair(o, h);
    }
    // Public bodies written with and without "NHS Trust" / "NHS Foundation Trust": listed for review only.
    const nhsKey = (n: string) => orgNameKey(n).replace(/ (university )?(teaching )?(hospitals? )?nhs( foundation)? trust$/, "").replace(/ (university )?(teaching )?hospitals?$/, "");
    const byNhs = new Map<string, Org[]>();
    for (const o of orgs) {
      if (o.ch || (o.org_type && INDIVIDUAL.test(o.org_type))) continue;
      const k = nhsKey(o.name);
      if (k === orgNameKey(o.name) && !/hospital/i.test(o.name)) continue;
      if (k.length < 5) continue;
      (byNhs.get(k) ?? byNhs.set(k, []).get(k)!).push(o);
    }
    for (const [, g] of byNhs) {
      if (g.length < 2 || g.length > 6 || !g.some((o) => / nhs /i.test(` ${o.name} `))) continue;
      for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) addPair(g[i], g[j]);
    }
    // Individual donors: near matches (nicknames, doubled letters) and same-name pages with no donor type.
    const byDonor = new Map<string, Org[]>();
    for (const o of orgs) {
      if (o.ch || (o.org_type && !INDIVIDUAL.test(o.org_type))) continue;
      const k = personVariantKey(donorNameKey(o.name));
      if (k.split(" ").length < 2) continue;
      (byDonor.get(k) ?? byDonor.set(k, []).get(k)!).push(o);
    }
    for (const [, g] of byDonor) {
      if (g.length < 2 || g.length > 12 || !g.some((o) => INDIVIDUAL.test(o.org_type ?? ""))) continue;
      for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) addPair(g[i], g[j]);
    }
    const gone = new Set<number>();
    for (const [a, b] of pairs) {
      if (gone.has(a.id) || gone.has(b.id)) continue;
      let d: Omit<CheckResult, "entityType" | "a" | "b">;
      if (undone.has(`organisation:${a.id}-${b.id}`)) d = { decision: "different", strength: null, reasons: ["An admin marked these as different, so they are kept apart."] };
      else d = decideOrgs(a, b);
      // Same name exactly with no other evidence: left to the existing same-name rule.
      if (d.decision === "unsure" && orgNameKey(a.name) === orgNameKey(b.name) && !(a.ch && b.ch) && !INDIVIDUAL.test(`${a.org_type ?? ""}${b.org_type ?? ""}`)) continue;
      results.push({ entityType: "organisation", a: { id: a.id, name: a.name }, b: { id: b.id, name: b.name }, ...d });
      summary.organisations[d.decision]++;
      if (d.decision === "same" && d.keptId) gone.add(d.keptId === a.id ? b.id : a.id);
    }
  }

  if (!opts.dryRun) {
    for (const r of results) {
      await db.execute(sql`
        insert into duplicate_checks (entity_type, entity_id_low, entity_id_high, name_low, name_high, decision, strength, reasons, checked_at)
        values (${r.entityType}, ${r.a.id}, ${r.b.id}, ${r.a.name}, ${r.b.name}, ${r.decision}, ${r.strength}, ${JSON.stringify(r.reasons)}::jsonb, now())
        on conflict (entity_type, entity_id_low, entity_id_high) do update set
          name_low = excluded.name_low, name_high = excluded.name_high, decision = excluded.decision, strength = excluded.strength,
          reasons = excluded.reasons, checked_at = now()`);
      if (r.decision === "different" && r.strength === "verified") {
        await db.execute(sql`
          update entity_duplicate_suggestions set review_status = 'rejected', reviewed_by = 'duplicate checker', reviewed_at = now()
          where entity_type = ${r.entityType} and review_status = 'unreviewed' and entity_id_low = ${r.a.id} and entity_id_high = ${r.b.id}`);
      }
      if (r.decision !== "same" || !r.keptId) continue;
      const mergedId = r.keptId === r.a.id ? r.b.id : r.a.id;
      try {
        if (r.entityType === "person") await combinePersonInto(r.keptId, mergedId, r.strength === "verified" ? "verified" : "inferred", r.reasons);
        else await combineOrganisationInto(r.keptId, mergedId, "name_variant", orgNameKey(r.keptId === r.a.id ? r.a.name : r.b.name), r.reasons);
        summary[r.entityType === "person" ? "people" : "organisations"].combined++;
      } catch (e) {
        summary[r.entityType === "person" ? "people" : "organisations"].failed++;
        log(`  not combined: ${r.a.name} (${r.a.id}) / ${r.b.name} (${r.b.id}): ${e instanceof Error ? e.message : e}`);
      }
    }
  }
  if (!opts.dryRun) {
    await tidyKeptSlugs("person", { log });
    await tidyKeptSlugs("organisation", { log });
  }
  return { results, summary };
}
