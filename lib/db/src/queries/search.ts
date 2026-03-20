import { db } from "../index";
import { people } from "../schema/people";
import { organisations } from "../schema/organisations";
import { appgs } from "../schema/appgs";
import { councils } from "../schema/local-government";
import { ilike, or, and, sql } from "drizzle-orm";

export type SearchResultItem = {
  id: number;
  label: string;
  slug: string;
  entityType: "person" | "organisation" | "appg" | "council";
  subtitle: string | null;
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
};

export async function globalSearch(query: string, opts?: GlobalSearchOpts): Promise<SearchResultItem[]> {
  const pattern = `%${query}%`;
  const basePeopleWhere = or(ilike(people.name, pattern), ilike(people.party, pattern), ilike(people.constituency, pattern));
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
    .where(peopleWhere ?? sql`1=0`)
    .limit(20);

  const baseOrgWhere = or(ilike(organisations.name, pattern), ilike(organisations.orgType, pattern));
  const orgConditions = baseOrgWhere ? [baseOrgWhere] : [];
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
    .limit(20);

  const appgResults = await db
    .select({
      id: appgs.id,
      label: appgs.name,
      slug: appgs.slug,
      subtitle: sql<string | null>`${appgs.category}`.as("subtitle"),
    })
    .from(appgs)
    .where(or(ilike(appgs.name, pattern), ilike(appgs.category, pattern)))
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
    .limit(20);

  return [
    ...peopleResults.map((r) => ({ ...r, entityType: "person" as const })),
    ...orgResults.map((r) => ({ ...r, entityType: "organisation" as const })),
    ...appgResults.map((r) => ({ ...r, entityType: "appg" as const })),
    ...councilResults.map((r) => ({ ...r, entityType: "council" as const })),
  ];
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
    .where(ilike(people.name, pattern))
    .limit(5);

  const orgResults = await db
    .select({
      label: organisations.name,
      slug: organisations.slug,
      subtitle: sql<string | null>`${organisations.orgType}`.as("subtitle"),
    })
    .from(organisations)
    .where(ilike(organisations.name, pattern))
    .limit(5);

  const appgResults = await db
    .select({
      label: appgs.name,
      slug: appgs.slug,
      subtitle: sql<string | null>`${appgs.category}`.as("subtitle"),
    })
    .from(appgs)
    .where(ilike(appgs.name, pattern))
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
