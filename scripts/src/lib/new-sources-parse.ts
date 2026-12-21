import { calendarDate } from "@workspace/db/calendarDate";
/**
 * Pure parsing helpers for the newer sources (no database access, so they can be tested alone).
 */

// ---------- Business appointment advice (GOV.UK) ----------

export const MINISTER_ROLE =
  /^(former\s+)?(the\s+)?(prime minister|deputy prime minister|minister|secretary of state|parliamentary under[- ]secretary|parliamentary secretary|chancellor of the|lord chancellor|attorney general|solicitor general|leader of the house|chief whip|government whip|whip|lord privy seal|paymaster general|chief secretary|financial secretary|economic secretary|exchequer secretary|advocate general|first secretary|lord commissioner|lords? in waiting|baroness in waiting|captain of)/i;

/** "Hammond, Stephen - Minister of State, ... - ACOBA advice" or "David Lammy - former Deputy Prime Minister ... - advice under ..." */
export function parseAdviceTitle(title: string): { name: string; formerRole: string } | null {
  const parts = title.split(/\s+[-–]\s+/);
  if (parts.length < 3) return null;
  let name = parts[0].trim();
  const m = name.match(/^([^,]+),\s*(.+)$/);
  if (m) name = `${m[2]} ${m[1]}`;
  const formerRole = parts.slice(1, -1).join(" - ").trim();
  if (!MINISTER_ROLE.test(formerRole)) return null;
  return { name: name.replace(/\s+/g, " "), formerRole };
}

const NOT_AN_EMPLOYER = /^(self[- ]employed|various|freelance|n\/a|none|own (company|business)|sole trader|book|memoir)/i;

/** "Advice letter: Poppy Gustafsson, Non-Executive Board Member, CFC Group Limited" */
export function parseLetterTitle(t: string): { role: string; employer: string | null } | null {
  const m = t.match(/^advice(?: letter)?:\s*(.+)$/i);
  if (!m) return null;
  const segs = m[1].split(",").map((s) => s.trim()).filter(Boolean);
  if (segs.length < 2) return null;
  if (segs.length === 2) return { role: segs[1], employer: null };
  const employer = segs[segs.length - 1];
  return { role: segs.slice(1, -1).join(", "), employer: NOT_AN_EMPLOYER.test(employer) ? null : employer };
}

// ---------- List of Ministers' Interests (GOV.UK HTML) ----------

function plain(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&rsquo;|’/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "The Rt Hon Louise Haigh MP, First Secretary of State" → name + role. */
export function splitMinisterHeading(h: string): { name: string; role: string } {
  const i = h.indexOf(",");
  const name = (i > 0 ? h.slice(0, i) : h).trim();
  return { name, role: i > 0 ? h.slice(i + 1).trim() : "" };
}

export type MinisterEntry = { department: string; minister: string; role: string; category: string; text: string };

export function parseMinistersList(body: string): MinisterEntry[] {
  const out: MinisterEntry[] = [];
  let dept = "";
  let minister = "";
  let role = "";
  let h4 = "";
  let h5 = "";
  let started = false;
  for (const [, tag, inner] of body.matchAll(/<(h2|h3|h4|h5|li)[^>]*>([\s\S]*?)<\/\1>/g)) {
    const t = plain(inner);
    if (tag === "h2") {
      started = !/^(introduction|guide to the categories)/i.test(t);
      dept = t;
      minister = "";
      continue;
    }
    if (!started) continue;
    if (tag === "h3") {
      ({ name: minister, role } = splitMinisterHeading(t));
      h4 = h5 = "";
    } else if (tag === "h4") {
      h4 = t.replace(/^\d+\.\s*/, "");
      h5 = "";
    } else if (tag === "h5") h5 = t;
    else if (tag === "li" && minister && t) {
      out.push({ department: dept, minister, role, category: [h4, h5].filter(Boolean).join(": ") || "Interest", text: t });
    }
  }
  return out;
}

// ---------- Scottish Parliament (MSP pages) ----------

export type Msp = { PersonID: number; ParliamentaryName: string; PreferredName?: string | null; IsCurrent: boolean };

export function mspDisplayName(m: Msp): string {
  const [last, first] = m.ParliamentaryName.split(",").map((s) => s.trim());
  return `${m.PreferredName?.trim() || first || ""} ${last}`.trim();
}

export function mspPageSlug(m: Msp): string {
  return mspDisplayName(m)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function decodeHtml(s: string): string {
  return s
    .replace(/<[^>]+>/g, " ")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

const MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December";
function entryDate(text: string): Date | null {
  const m = text.match(new RegExp(`\\[(?:Registered|Amended interest|Amended)\\s+(\\d{1,2} (?:${MONTHS}) \\d{4})\\]`, "i"));
  if (!m) return null;
  return calendarDate(m[1]) ?? null;
}

/** The register blocks on an MSP page: heading → entries. "No registrable interests." is skipped. */
export function parseMspRegister(html: string): { category: string; text: string; date: Date | null }[] {
  // The register sits after the "<Name>'s register of interests" heading; other tabs use the same markup.
  const anchor = html.search(/register of interests\s*<\/h4>/i);
  if (anchor < 0) return [];
  const start = html.indexOf('class="msp-list"', anchor);
  if (start < 0) return [];
  const endAt = html.indexOf("key-link-block", start);
  const section = html.slice(start, endAt > 0 ? endAt : undefined);
  const out: { category: string; text: string; date: Date | null }[] = [];
  for (const b of section.split('class="msp-list__block"').slice(1)) {
    const cat = decodeHtml(b.match(/<h4[^>]*>([\s\S]*?)<\/h4>/)?.[1] ?? "");
    for (const p of b.matchAll(/<p class="msp-list__subtitle">([\s\S]*?)<\/p>/g)) {
      const text = decodeHtml(p[1]);
      if (!text || /^no registrable interests\.?$/i.test(text)) continue;
      out.push({ category: cat, text, date: entryDate(text) });
    }
  }
  return out;
}

// ---------- Shared ----------

/** Excel serial (46217), dd/mm/yyyy, yyyy-mm-dd, "1 July 2026" → Date. */
export function parseLooseDate(v: string): Date | null {
  const s = v.trim();
  if (!s) return null;
  if (/^\d{5}$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Number(s) * 86400000);
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return calendarDate(`${y}-${m[2]}-${m[1]}`) ?? null; // not a real day (e.g. 31/02) → no date
  }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return calendarDate(m[0]) ?? null; // "1900-01-00" → no date
  const d = new Date(`${s} 12:00 UTC`);
  return Number.isNaN(d.getTime()) ? null : (calendarDate(d) ?? null);
}

/** Titles like "Rt Hon Sir Keir Starmer KCB KC MP" → "keir starmer" for name matching. */
export function personMatchKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/\b(the|rt|hon|right|honourable|sir|dame|dr|mr|mrs|ms|miss|lord|lady|baroness|baron|viscount|earl|mp|msp|mla|kc|qc|kcb|cbe|obe|mbe|dbe|pc|frs|cmg)\b\.?/g, " ")
    .replace(/[^a-z' -]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
