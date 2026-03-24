export function getPersonRoute(slug: string): string {
  return `/person/${slug}`;
}

export function getOrganisationRoute(slug: string): string {
  return `/organisation/${slug}`;
}

/** Deep link by UK Companies House company number; redirects to organisation profile when linked. */
export function getCompanyLookupRoute(companyNumber: string): string {
  return `/company/${encodeURIComponent(companyNumber.trim())}`;
}

export function getAppgRoute(slug: string): string {
  return `/appg/${slug}`;
}

export function getEntityRoute(entityType: string, slug: string): string {
  switch (entityType.toLowerCase()) {
    case "person":
      return getPersonRoute(slug);
    case "organisation":
      return getOrganisationRoute(slug);
    case "appg":
      return getAppgRoute(slug);
    case "council":
      return getCouncilRoute(slug);
    default:
      return `/search?q=${encodeURIComponent(slug)}`;
  }
}

export function getEntityRouteFromParts(entityType?: string | null, slug?: string | null): string {
  if (!entityType || !slug) return "/search";
  return getEntityRoute(entityType, slug);
}

export function getRecordRoute(id: number | string): string {
  return `/records/${id}`;
}

export function getAdminRecordEditRoute(id: number | string): string {
  return `/admin/record/${id}`;
}

export function getSourceRoute(id: number | string): string {
  return `/sources/${id}`;
}

export function getSearchRoute(query?: string): string {
  if (!query) return "/search";
  return `/search?q=${encodeURIComponent(query)}`;
}

export function getCouncilRoute(slug: string): string {
  return `/local/council/${slug}`;
}

export function getCouncilPlanningRoute(slug: string): string {
  return `/local/council/${slug}/planning`;
}

export function getLocalPlanningDetailRoute(id: number | string): string {
  return `/local/planning/${id}`;
}

export function getPlanningIndexRoute(): string {
  return "/local/planning";
}

export function getWhoRepresentsMeRoute(): string {
  return "/local/who-represents-me";
}

/** Deep link to Graph Explorer with entity pre-selected for "Explore network" mode. */
export function getGraphExplorerExploreRoute(entityType: string, id: number, label: string, slug: string): string {
  const params = new URLSearchParams({
    explore: `${entityType}:${id}`,
    label,
    slug,
  });
  return `/graph-explorer?${params.toString()}`;
}
