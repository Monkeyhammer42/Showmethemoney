/**
 * Name keys used to decide when two pages name the same donor or body.
 * Pure functions (no database), so the rules can be tested on their own.
 */

/** "British National Party [De-registered 08/01/16]" → "British National Party". */
export function stripDeregistered(name: string): string {
  return name
    .replace(/\s*[[(]\s*de-?registered[^\])]*[\])]\s*$/i, "")
    .trim();
}

const TITLES = [
  "mr", "mrs", "ms", "miss", "mx", "dr", "prof", "professor", "sir", "dame", "lord", "lady", "baron", "baroness",
  "viscount", "viscountess", "earl", "countess", "rt", "hon", "honourable", "right", "the", "rev", "revd", "reverend", "cllr", "councillor",
];
const POST_NOMINALS = ["obe", "mbe", "cbe", "kbe", "dbe", "gbe", "cvo", "kcvo", "gcvo", "lvo", "mvo", "kcmg", "gcmg", "cmg", "kcb", "gcb", "cb", "ch", "om", "kc", "qc", "frs", "freng", "frsa", "fca", "phd", "mp", "msp", "ms", "jp", "dl", "bt", "bart"];

/**
 * An individual donor's name for exact matching: capitals, punctuation, spacing and titles
 * (Mr, Mrs, Dr, Sir, Lord, Rt Hon …) and letters after the name (OBE, KC …) are ignored.
 * "Mr Gary  Lubner" and "Gary Lubner" give the same key. Nothing else is changed: no nicknames,
 * no spelling fixes. Those are near matches, which go to review and are never combined automatically.
 */
export function donorNameKey(name: string): string {
  const words = stripDeregistered(name)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’'`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  let i = 0;
  while (i < words.length - 1 && TITLES.includes(words[i]!)) i++;
  let j = words.length;
  while (j > i + 1 && POST_NOMINALS.includes(words[j - 1]!)) j--;
  return words.slice(i, j).join(" ");
}

/** True when the Electoral Commission type is an individual (a person), not a body. */
export function isIndividualType(t: string | null | undefined): boolean {
  return /^individual( donor)?$/i.test((t ?? "").trim());
}

/**
 * Donor types whose pages are combined on an exact cleaned name when both pages carry the SAME type:
 * individual donors, and "Impermissible Donor" (the Electoral Commission's type for a donor whose
 * donation was not allowed; this can be a person or a body). Names with a company word (BODY_WORD)
 * are left to the stricter body rules.
 */
export function isDonorNameType(t: string | null | undefined): boolean {
  return /^(individual( donor)?|impermissible donor)$/i.test((t ?? "").trim());
}

/** Words that mark a body's name, not a person's. */
export const BODY_WORD = /\b(ltd|limited|plc|llp|lp|group|holdings|services|council|association|trust|foundation|union|party|society|company|properties|government|fund|bank|club|partners)\b/i;

const SMALL = new Set(["and", "of", "the", "for", "in", "on", "at", "to", "&"]);

/**
 * "Her Majesty's Revenue and Customs (HMRC)" → "HMRC", only when the letters in brackets are the
 * initials of the words before them (small words like "and", "of" may be skipped; "Her Majesty's"
 * may be written HM). Returns null otherwise, so "Fund (XYZ)" with unrelated letters is not matched.
 */
export function bracketAcronym(name: string): string | null {
  const m = /^(.+?)\s*\(([A-Za-z&]{2,10})\)\s*$/.exec(name.trim());
  if (!m) return null;
  const acr = m[2]!.replace(/&/g, "").toUpperCase();
  const words = m[1]!
    .replace(/[’']s\b/g, "")
    .split(/[^A-Za-z&]+/)
    .filter(Boolean);
  const all = words.map((w) => w[0]!.toUpperCase()).join("");
  const big = words.filter((w) => !SMALL.has(w.toLowerCase())).map((w) => w[0]!.toUpperCase()).join("");
  return acr === all || acr === big ? acr : null;
}
