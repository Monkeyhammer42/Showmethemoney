/**
 * Pure helpers for the Companies House Public Data API
 * (https://developer-specs.company-information.service.gov.uk/). No I/O here.
 */

export type ChOfficerItem = {
  name?: string;
  officer_role?: string;
  appointed_on?: string;
  resigned_on?: string;
  date_of_birth?: { month?: number; year?: number };
  links?: { officer?: { appointments?: string }; self?: string };
};

export type ChPscItem = {
  name?: string;
  kind?: string;
  notified_on?: string;
  ceased_on?: string;
  date_of_birth?: { month?: number; year?: number };
  links?: { self?: string };
  name_elements?: { forename?: string; middle_name?: string; surname?: string; title?: string };
};

export type ParsedOfficer = {
  chOfficerId: string;
  name: string;
  displayName: string;
  officerRole: string;
  appointedOn: string | null;
  resignedOn: string | null;
  dobMonth: number | null;
  dobYear: number | null;
};

export type ParsedPsc = {
  chPscId: string;
  name: string;
  displayName: string;
  notifiedOn: string | null;
  ceasedOn: string | null;
  dobMonth: number | null;
  dobYear: number | null;
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const isoOrNull = (v: unknown) => (typeof v === "string" && ISO.test(v.slice(0, 10)) ? v.slice(0, 10) : null);

/** Companies House stores individuals as "SURNAME, Forename Middle". Return "Forename Middle Surname". */
export function chNameToDisplay(raw: string): string {
  const name = raw.trim().replace(/\s+/g, " ");
  const m = name.match(/^([^,]+),\s*(.+)$/);
  const titleCase = (s: string) =>
    s
      .toLowerCase()
      .split(" ")
      .map((w) => w.replace(/(^|[-'])([a-z])/g, (_, p, c) => p + c.toUpperCase()))
      .join(" ");
  if (!m) return name === name.toUpperCase() ? titleCase(name) : name;
  const surname = m[1].trim();
  const given = m[2].trim();
  return `${given} ${surname === surname.toUpperCase() ? titleCase(surname) : surname}`;
}

/** "/officers/AbC123xyz/appointments" → "AbC123xyz". */
export function officerIdFromLinks(item: ChOfficerItem): string | null {
  const link = item.links?.officer?.appointments ?? "";
  const m = link.match(/\/officers\/([^/]+)\/appointments/);
  return m ? m[1] : null;
}

export function parseOfficers(items: ChOfficerItem[] | undefined | null): ParsedOfficer[] {
  const out: ParsedOfficer[] = [];
  const seen = new Set<string>();
  for (const it of items ?? []) {
    const name = (it.name ?? "").trim();
    if (!name) continue;
    const role = (it.officer_role ?? "unknown").trim();
    const officerId = officerIdFromLinks(it) ?? `${name}|${role}|${it.appointed_on ?? ""}`;
    // One person can hold several roles at one company; key on id + role + appointment date.
    const key = `${officerId}|${role}|${it.appointed_on ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      chOfficerId: key,
      name,
      displayName: chNameToDisplay(name),
      officerRole: role,
      appointedOn: isoOrNull(it.appointed_on),
      resignedOn: isoOrNull(it.resigned_on),
      dobMonth: it.date_of_birth?.month ?? null,
      dobYear: it.date_of_birth?.year ?? null,
    });
  }
  return out;
}

/** Only individuals (not companies / legal persons) can be matched to people. */
export function parsePscIndividuals(items: ChPscItem[] | undefined | null): ParsedPsc[] {
  const out: ParsedPsc[] = [];
  for (const it of items ?? []) {
    if (!(it.kind ?? "").includes("individual")) continue;
    const name = (it.name ?? "").trim();
    if (!name) continue;
    const id = (it.links?.self ?? "").split("/").filter(Boolean).pop() ?? `${name}|${it.notified_on ?? ""}`;
    const ne = it.name_elements;
    const displayName = ne?.surname ? [ne.forename, ne.middle_name, ne.surname].filter(Boolean).join(" ") : chNameToDisplay(name);
    out.push({
      chPscId: id,
      name,
      displayName,
      notifiedOn: isoOrNull(it.notified_on),
      ceasedOn: isoOrNull(it.ceased_on),
      dobMonth: it.date_of_birth?.month ?? null,
      dobYear: it.date_of_birth?.year ?? null,
    });
  }
  return out;
}

/**
 * Key for a NAME-ONLY comparison between a Companies House individual and a person
 * (titles dropped; middle names dropped). A hit is only ever an *inferred* link that
 * needs human review — never a verified one.
 */
export function personNameMatchKey(displayName: string): string {
  const drop = new Set(["mr", "mrs", "ms", "miss", "mx", "dr", "prof", "sir", "dame", "lord", "lady", "baroness", "baron", "rt", "hon", "the", "mp", "cbe", "obe", "mbe", "kc", "qc"]);
  const words = displayName
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9 -]+/g, " ")
    .split(/\s+/)
    .filter((w) => w && !drop.has(w));
  if (words.length === 0) return "";
  if (words.length === 1) return words[0];
  return `${words[0]} ${words[words.length - 1]}`;
}
