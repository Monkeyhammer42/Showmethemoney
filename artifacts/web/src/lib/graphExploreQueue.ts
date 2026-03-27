import type { SavedInvestigation } from "@/lib/savedInvestigations";

const KEY = "graph_explore_queue";

export type QueuedExplore = {
  ref: string;
  label: string;
  slug: string;
};

export function getExploreQueue(): QueuedExplore[] {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return [];
    const p = JSON.parse(raw) as unknown;
    if (!Array.isArray(p)) return [];
    return p.filter(
      (x): x is QueuedExplore =>
        typeof x === "object" &&
        x !== null &&
        typeof (x as QueuedExplore).ref === "string" &&
        typeof (x as QueuedExplore).label === "string" &&
        typeof (x as QueuedExplore).slug === "string",
    );
  } catch {
    return [];
  }
}

export function setExploreQueue(items: QueuedExplore[]): void {
  sessionStorage.setItem(KEY, JSON.stringify(items));
}

/** Take the next queued profile and remove it from storage. */
export function shiftNextExplore(): QueuedExplore | null {
  const q = getExploreQueue();
  if (q.length === 0) return null;
  const [first, ...rest] = q;
  setExploreQueue(rest);
  return first;
}

/**
 * Build queue from saved entity investigations and return the URL for the first graph view.
 * Expects payload: { entityType, slug, id: number, label?: string } (id added when saving from profiles).
 */
export function setExploreQueueFromInvestigations(invs: SavedInvestigation[]): string | null {
  const queued: QueuedExplore[] = [];
  for (const inv of invs) {
    if (inv.type !== "entity") continue;
    const et = inv.payload.entityType as string;
    const id = inv.payload.id as number | undefined;
    const slug = inv.payload.slug as string | undefined;
    const label = (inv.payload.label as string | undefined) ?? inv.name;
    if (!slug || (et !== "person" && et !== "organisation" && et !== "appg")) continue;
    if (typeof id !== "number" || !Number.isFinite(id)) continue;
    queued.push({
      ref: `${et}:${id}`,
      label,
      slug,
    });
  }
  if (queued.length === 0) return null;
  const [first, ...rest] = queued;
  setExploreQueue(rest);
  const params = new URLSearchParams({
    explore: first.ref,
    label: first.label,
    slug: first.slug,
    mode: "explore",
  });
  return `/graph-explorer?${params.toString()}`;
}
