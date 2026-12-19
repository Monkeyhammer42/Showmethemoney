/**
 * Makes a stored copy of a source row smaller without losing any of its values.
 *
 * - Parliament's interests API repeats, in every row, each field's description, type and web links.
 *   Those are the same for every row, so only each field's name and value are kept, and fields
 *   with no value are left out.
 * - Electoral Commission rows have about 30 columns, many of them empty. Empty columns are left out.
 *
 * Anything that is not valid JSON is kept as it is.
 */
export function slimRaw(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
    if (typeof v === "string") v = JSON.parse(v);
  } catch {
    return raw;
  }
  if (!v || typeof v !== "object") return raw;
  const out = JSON.stringify(slimValue(v, false));
  return out.length < raw.length ? out : raw;
}

const FIELD_META = new Set(["description", "type", "typeInfo"]);

function isEmpty(x: unknown): boolean {
  return x == null || (typeof x === "string" && x.trim() === "") || (Array.isArray(x) && x.length === 0);
}

function slimValue(v: unknown, inFields: boolean): unknown {
  if (Array.isArray(v)) {
    const arr = v.map((x) => slimValue(x, inFields));
    // Inside a list of fields, drop fields that hold nothing.
    return inFields ? arr.filter((f) => !(f && typeof f === "object" && !Array.isArray(f) && Object.keys(f).length <= 1)) : arr;
  }
  if (!v || typeof v !== "object") return v;
  const o: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (k === "links") continue;
    if (inFields && FIELD_META.has(k)) continue;
    if (isEmpty(x)) continue;
    o[k] = k === "fields" || k === "values" ? slimValue(x, true) : slimValue(x, inFields && false);
  }
  return o;
}
