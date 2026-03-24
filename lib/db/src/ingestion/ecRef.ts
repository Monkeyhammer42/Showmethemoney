/** Trim and treat empty as null — use for storage and matching. */
export function normalizeEcRef(ref: string | null | undefined): string | null {
  if (ref == null) return null;
  const t = String(ref).trim();
  return t === "" ? null : t;
}

/**
 * Extract Electoral Commission donation reference from a CSV row whose keys are already
 * normalized (see normKey in electoralCommissionIngest).
 */
export function extractEcRefFromEcCsvRow(normalizedRow: Record<string, string>): string | null {
  const directKeys = [
    "ecref",
    "ecrefno",
    "ec_reference",
    "ecreferencenumber",
    "electoralcommissionreference",
    "ecreference",
    "donationreference",
    "donationref",
    "referencenumber",
  ];
  for (const k of directKeys) {
    const v = normalizedRow[k];
    if (v != null && String(v).trim() !== "") return normalizeEcRef(String(v));
  }
  for (const [k, v] of Object.entries(normalizedRow)) {
    const nk = k.toLowerCase().replace(/\s+/g, "");
    if (v == null || String(v).trim() === "") continue;
    if (nk.includes("ecref")) return normalizeEcRef(String(v));
  }
  return null;
}
