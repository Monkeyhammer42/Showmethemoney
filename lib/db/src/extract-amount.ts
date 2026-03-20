/**
 * Extract monetary value from interest/travel description text.
 * Handles: trailing total (e.g. "| 981.00"), multiple £ amounts (summed), or first £ amount.
 * Returns null if none found.
 */
export function extractAmountFromText(text: string | null | undefined): string | null {
  if (!text || typeof text !== "string") return null;
  const clean = text.trim();

  // 1. Trailing total: "| 981.00" or "| 981" at end (common in register of interests)
  const trailingMatch = clean.match(/\|\s*([\d,]+(?:\.\d{2})?)\s*$/);
  if (trailingMatch) return trailingMatch[1].replace(/,/g, "");

  // 2. All £ amounts: sum them (e.g. "Flights (£435), accommodation (£346)" → 781)
  const poundMatches = [...clean.matchAll(/£\s*([\d,]+(?:\.\d{2})?)/g)];
  if (poundMatches.length > 0) {
    const sum = poundMatches.reduce((acc, m) => acc + parseFloat(m[1].replace(/,/g, "")), 0);
    return sum.toFixed(2);
  }

  // 3. First £ amount
  const firstMatch = clean.match(/£\s*([\d,]+(?:\.\d{2})?)/);
  if (firstMatch) return firstMatch[1].replace(/,/g, "");

  return null;
}
