export type SavedInvestigationType = "entity" | "query" | "path" | "compare";

export type SavedInvestigation = {
  id: string;
  name: string;
  type: SavedInvestigationType;
  payload: Record<string, unknown>;
  notes?: string;
  createdAt: string;
};

const STORAGE_KEY = "influence_saved_investigations";

export function getSavedInvestigations(): SavedInvestigation[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is SavedInvestigation =>
        typeof x === "object" &&
        x !== null &&
        typeof (x as SavedInvestigation).id === "string" &&
        typeof (x as SavedInvestigation).name === "string" &&
        typeof (x as SavedInvestigation).type === "string" &&
        typeof (x as SavedInvestigation).payload === "object" &&
        typeof (x as SavedInvestigation).createdAt === "string",
    );
  } catch {
    return [];
  }
}

export function saveInvestigation(inv: Omit<SavedInvestigation, "id" | "createdAt">): void {
  const list = getSavedInvestigations();
  const newInv: SavedInvestigation = {
    ...inv,
    id: crypto.randomUUID?.() ?? `inv-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    createdAt: new Date().toISOString(),
  };
  list.unshift(newInv);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

export function deleteInvestigation(id: string): void {
  const list = getSavedInvestigations().filter((x) => x.id !== id);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

export function updateInvestigation(id: string, updates: Partial<Pick<SavedInvestigation, "name" | "notes">>): void {
  const list = getSavedInvestigations();
  const idx = list.findIndex((x) => x.id === id);
  if (idx >= 0) {
    list[idx] = { ...list[idx], ...updates };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  }
}
