export type WatchlistEntry = {
  entityType: "person" | "organisation";
  entityId: number;
  slug: string;
  name?: string;
  createdAt: string;
};

const STORAGE_KEY = "influence_watchlist";

function loadAll(): WatchlistEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is WatchlistEntry =>
        typeof x === "object" &&
        x !== null &&
        typeof (x as WatchlistEntry).entityType === "string" &&
        typeof (x as WatchlistEntry).entityId === "number" &&
        typeof (x as WatchlistEntry).slug === "string" &&
        typeof (x as WatchlistEntry).createdAt === "string",
    );
  } catch {
    return [];
  }
}

function saveAll(items: WatchlistEntry[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
}

export function getWatchlist(): WatchlistEntry[] {
  return loadAll();
}

export function isInWatchlist(entityType: "person" | "organisation", entityId: number): boolean {
  return loadAll().some(
    (e) => e.entityType === entityType && e.entityId === entityId
  );
}

export function addToWatchlist(entry: Omit<WatchlistEntry, "createdAt">): void {
  const list = loadAll();
  if (list.some((e) => e.entityType === entry.entityType && e.entityId === entry.entityId)) {
    return;
  }
  list.unshift({
    ...entry,
    createdAt: new Date().toISOString(),
  });
  saveAll(list);
}

export function removeFromWatchlist(
  entityType: "person" | "organisation",
  entityId: number
): void {
  const list = loadAll().filter(
    (e) => !(e.entityType === entityType && e.entityId === entityId)
  );
  saveAll(list);
}

export function toggleWatchlist(entry: Omit<WatchlistEntry, "createdAt">): boolean {
  const inList = isInWatchlist(entry.entityType, entry.entityId);
  if (inList) {
    removeFromWatchlist(entry.entityType, entry.entityId);
    return false;
  } else {
    addToWatchlist(entry);
    return true;
  }
}
