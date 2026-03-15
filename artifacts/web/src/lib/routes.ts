export function getPersonRoute(slug: string): string {
  return `/person/${slug}`;
}

export function getOrganisationRoute(slug: string): string {
  return `/search?q=${encodeURIComponent(slug.replace(/-/g, " "))}`;
}

export function getAppgRoute(slug: string): string {
  return `/search?q=${encodeURIComponent(slug.replace(/-/g, " "))}`;
}

export function getEntityRoute(entityType: string, slug: string): string {
  switch (entityType.toLowerCase()) {
    case "person":
      return getPersonRoute(slug);
    case "organisation":
      return `/search?q=${encodeURIComponent(slug.replace(/-/g, " "))}`;
    case "appg":
      return `/search?q=${encodeURIComponent(slug.replace(/-/g, " "))}`;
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

export function getSourceRoute(id: number | string): string {
  return `/sources/${id}`;
}

export function getSearchRoute(query?: string): string {
  if (!query) return "/search";
  return `/search?q=${encodeURIComponent(query)}`;
}
