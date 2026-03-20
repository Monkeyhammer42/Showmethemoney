export type Annotation = {
  id: string;
  entityType: "person" | "organisation";
  entityId: number;
  text: string;
  createdAt: string;
};

const STORAGE_KEY = "influence_annotations";

function loadAll(): Annotation[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is Annotation =>
        typeof x === "object" &&
        x !== null &&
        typeof (x as Annotation).id === "string" &&
        typeof (x as Annotation).entityType === "string" &&
        typeof (x as Annotation).entityId === "number" &&
        typeof (x as Annotation).text === "string" &&
        typeof (x as Annotation).createdAt === "string",
    );
  } catch {
    return [];
  }
}

function saveAll(items: Annotation[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
}

export function getAnnotations(
  entityType: "person" | "organisation",
  entityId: number
): Annotation[] {
  return loadAll().filter(
    (a) => a.entityType === entityType && a.entityId === entityId
  );
}

export function addAnnotation(
  entityType: "person" | "organisation",
  entityId: number,
  text: string
): Annotation {
  const list = loadAll();
  const newAnnotation: Annotation = {
    id: crypto.randomUUID?.() ?? `ann-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    entityType,
    entityId,
    text,
    createdAt: new Date().toISOString(),
  };
  list.unshift(newAnnotation);
  saveAll(list);
  return newAnnotation;
}

export function deleteAnnotation(id: string): void {
  const list = loadAll().filter((a) => a.id !== id);
  saveAll(list);
}

export function updateAnnotation(id: string, text: string): void {
  const list = loadAll();
  const idx = list.findIndex((a) => a.id === id);
  if (idx >= 0) {
    list[idx] = { ...list[idx], text };
    saveAll(list);
  }
}
