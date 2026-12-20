import { db } from "../index";
import { people } from "../schema/people";
import { organisations } from "../schema/organisations";
import { notFoldedId, notFoldedPersonId } from "./combines";
import { appgs } from "../schema/appgs";
import { councils } from "../schema/local-government";
import { records } from "../schema/records";
import { ilike, or, and, sql } from "drizzle-orm";

export type SearchResultItem = {
  id: number;
  label: string;
  slug: string;
  entityType: "person" | "organisation" | "appg" | "council";
  subtitle: string | null;
  hasParliament: boolean;
  hasAppgLinks: boolean;
  /** Internal text-match value used for ordering; stripped before results are returned. */
  rankScore?: number;
};

export type AutocompleteSuggestion = {
  label: string;
  slug: string;
  entityType: "person" | "organisation" | "appg" | "council";
  subtitle: string | null;
};

export type GlobalSearchOpts = {
  party?: string;
  sector?: string;
  chamber?: string;
  hasParliament?: boolean;
  hasAppgLinks?: boolean;
};

const escRe = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const queryWords = (q: string) => q.toLowerCase().split(/[^a-z0-9']+/i).filter((w) => w.length >= 2).slice(0, 6);

/** Name matches the whole text, or (for several words) contains every word. */
function nameMatches(col: any, query: string) {
  const words = queryWords(query);
  const whole = ilike(col, `%${query.trim()}%`);
  return words.length > 1 ? or(whole, and(...words.map((w) => ilike(col, `%${w}%`)))) : whole;
}

/**
 * Order in the database, so the best text matches are the ones kept: exact name, then names
 * starting with the text, then whole-word matches ("Hester" before "Chester"), then the rest.
 */
function matchOrder(col: any, query: string) {
  const q = query.trim().toLowerCase();
  const words = queryWords(query);
  const wordRe = `\\m${escRe(q)}\\M`;
  const allWords = words.length ? sql.join(words.map((w) => sql`${col} ~* ${`\\m${escRe(w)}\\M`}`), sql` and `) : sql`false`;
  return sql`case when lower(${col}) = ${q} then 0 when ${col} ~* ${wordRe} then 1
    when ${allWords} then 2 when lower(${col}) like ${q + "%"} then 3 else 4 end, length(${col})`;
}

function computeRankScore(label: string, query: string, subtitle?: string | null): number {
  const l = label.toLowerCase();
  const q = query.toLowerCase().trim();
  const s = (subtitle ?? "").toLowerCase();
  if (!q) return 0;
  if (l === q) return 100;
  const whole = new RegExp(`\\b${escRe(q)}\\b`);
  if (whole.test(l)) return l.startsWith(q) ? 80 : 70;
  const words = queryWords(q);
  if (words.length > 1 && words.every((w) => new RegExp(`\\b${escRe(w)}\\b`).test(l))) return 65;
  if (l.startsWith(q)) return 55;
  if (l.includes(q)) return 50;
  if (words.length > 1 && words.every((w) => l.includes(w))) return 40;
  if (s.includes(q)) return 30;
  return 10;
}

export async function globalSearch(query: string, opts?: GlobalSearchOpts): Promise<SearchResultItem[]> {
  const pattern = `%${query}%`;
  const basePeopleWhere = or(nameMatches(people.name, query), ilike(people.party, pattern), ilike(people.constituency, pattern));
  const peopleConditions = basePeopleWhere ? [basePeopleWhere] : [];
  if (opts?.party) peopleConditions.push(ilike(people.party, `%${opts.party}%`));
  if (opts?.chamber) peopleConditions.push(ilike(people.chamber, `%${opts.chamber}%`));
  const peopleWhere = peopleConditions.length > 0 ? and(...peopleConditions) : undefined;

  const peopleResults = await db
    .select({
      id: people.id,
      label: people.name,
      slug: people.slug,
      subtitle: sql<string | null>`${people.party}`.as("subtitle"),
    })
    .from(people)
    .where(peopleWhere ? and(peopleWhere, notFoldedPersonId(people.id)) : sql`1=0`)
    .orderBy(matchOrder(people.name, query))
    .limit(25);

  const baseOrgWhere = or(nameMatches(organisations.name, query), ilike(organisations.orgType, pattern));
  const orgConditions = baseOrgWhere ? [baseOrgWhere, notFoldedId(organisations.id)] : [];
  if (opts?.sector) orgConditions.push(ilike(organisations.sector, `%${opts.sector}%`));
  const orgWhere = orgConditions.length > 0 ? and(...orgConditions) : undefined;

  const orgResults = await db
    .select({
      id: organisations.id,
      label: organisations.name,
      slug: organisations.slug,
      subtitle: sql<string | null>`${organisations.orgType}`.as("subtitle"),
    })
    .from(organisations)
    .where(orgWhere ?? sql`1=0`)
    .orderBy(matchOrder(organisations.name, query))
    .limit(25);

  const appgResults = await db
    .select({
      id: appgs.id,
      label: appgs.name,
      slug: appgs.slug,
      subtitle: sql<string | null>`${appgs.category}`.as("subtitle"),
    })
    .from(appgs)
    .where(or(nameMatches(appgs.name, query), ilike(appgs.category, pattern)))
    .orderBy(matchOrder(appgs.name, query))
    .limit(20);

  const councilResults = await db
    .select({
      id: councils.id,
      label: councils.name,
      slug: councils.slug,
      subtitle: sql<string | null>`${councils.tier}`.as("subtitle"),
    })
    .from(councils)
    .where(or(ilike(councils.name, pattern), ilike(councils.slug, pattern)))
    .orderBy(matchOrder(councils.name, query))
    .limit(20);

  const peopleWithSignals = await Promise.all(
    peopleResults.map(async (r) => {
      const appgLink = await db
        .select({ c: sql<number>`count(*)` })
        .from(records)
        .where(and(sql`${records.personId} = ${r.id}`, sql`${records.appgId} is not null`));
      const hasAppgLinks = Number(appgLink[0]?.c ?? 0) > 0;
      const hasParliament = r.subtitle != null
        ? Boolean(
            await db
              .select({ id: people.id })
              .from(people)
              .where(and(sql`${people.id} = ${r.id}`, sql`${people.parliamentMemberId} is not null`))
              .limit(1)
              .then((rows) => rows.length > 0),
          )
        : false;
      return {
        ...r,
        entityType: "person" as const,
        hasParliament,
        hasAppgLinks,
        rankScore: computeRankScore(r.label, query, r.subtitle),
      };
    }),
  );

  const orgWithSignals = await Promise.all(
    orgResults.map(async (r) => {
      const appgLink = await db
        .select({ c: sql<number>`count(*)` })
        .from(records)
        .where(and(sql`${records.organisationId} = ${r.id}`, sql`${records.appgId} is not null`));
      const hasAppgLinks = Number(appgLink[0]?.c ?? 0) > 0;
      const hasParliament = await db
        .select({ c: sql<number>`count(*)` })
        .from(records)
        .where(
          and(
            sql`${records.organisationId} = ${r.id}`,
            sql`${records.personId} is not null`,
            sql`exists (select 1 from people p where p.id = ${records.personId} and p.parliament_member_id is not null)`,
          ),
        )
        .then((rows) => Number(rows[0]?.c ?? 0) > 0);

      return {
        ...r,
        entityType: "organisation" as const,
        hasParliament,
        hasAppgLinks,
        rankScore: computeRankScore(r.label, query, r.subtitle),
      };
    }),
  );

  const appgWithSignals = await Promise.all(
    appgResults.map(async (r) => {
      const hasAppgLinks = await db
        .select({ c: sql<number>`count(*)` })
        .from(records)
        .where(sql`${records.appgId} = ${r.id}`)
        .then((rows) => Number(rows[0]?.c ?? 0) > 0);
      const hasParliament = await db
        .select({ c: sql<number>`count(*)` })
        .from(records)
        .where(
          and(
            sql`${records.appgId} = ${r.id}`,
            sql`${records.personId} is not null`,
            sql`exists (select 1 from people p where p.id = ${records.personId} and p.parliament_member_id is not null)`,
          ),
        )
        .then((rows) => Number(rows[0]?.c ?? 0) > 0);

      return {
        ...r,
        entityType: "appg" as const,
        hasParliament,
        hasAppgLinks,
        rankScore: computeRankScore(r.label, query, r.subtitle),
      };
    }),
  );

  const councilsWithSignals = councilResults.map((r) => ({
    ...r,
    entityType: "council" as const,
    hasParliament: false,
    hasAppgLinks: false,
    rankScore: computeRankScore(r.label, query, r.subtitle),
  }));

  const combined = [...peopleWithSignals, ...orgWithSignals, ...appgWithSignals, ...councilsWithSignals]
    .filter((r) => (opts?.hasParliament ? r.hasParliament : true))
    .filter((r) => (opts?.hasAppgLinks ? r.hasAppgLinks : true))
    // Sorted by how closely the name matches the search text only — never by an entity's links or activity.
    .sort((a, b) => (b.rankScore ?? 0) - (a.rankScore ?? 0) || a.label.localeCompare(b.label));

  // The text-match value is internal and not returned (no scores in public output).
  return combined.slice(0, 80).map(({ rankScore: _textMatch, ...rest }) => rest as SearchResultItem);
}

export async function getAutocompleteSuggestions(query: string): Promise<AutocompleteSuggestion[]> {
  const pattern = `%${query}%`;

  const peopleResults = await db
    .select({
      label: people.name,
      slug: people.slug,
      subtitle: sql<string | null>`${people.party}`.as("subtitle"),
    })
    .from(people)
    .where(and(nameMatches(people.name, query), notFoldedPersonId(people.id)))
    .orderBy(matchOrder(people.name, query))
    .limit(5);

  const orgResults = await db
    .select({
      label: organisations.name,
      slug: organisations.slug,
      subtitle: sql<string | null>`${organisations.orgType}`.as("subtitle"),
    })
    .from(organisations)
    .where(and(nameMatches(organisations.name, query), notFoldedId(organisations.id)))
    .orderBy(matchOrder(organisations.name, query))
    .limit(5);

  const appgResults = await db
    .select({
      label: appgs.name,
      slug: appgs.slug,
      subtitle: sql<string | null>`${appgs.category}`.as("subtitle"),
    })
    .from(appgs)
    .where(nameMatches(appgs.name, query))
    .orderBy(matchOrder(appgs.name, query))
    .limit(5);

  const councilResults = await db
    .select({
      label: councils.name,
      slug: councils.slug,
      subtitle: sql<string | null>`${councils.tier}`.as("subtitle"),
    })
    .from(councils)
    .where(ilike(councils.name, pattern))
    .limit(5);

  return [
    ...peopleResults.map((r) => ({ ...r, entityType: "person" as const })),
    ...orgResults.map((r) => ({ ...r, entityType: "organisation" as const })),
    ...appgResults.map((r) => ({ ...r, entityType: "appg" as const })),
    ...councilResults.map((r) => ({ ...r, entityType: "council" as const })),
  ];
}
