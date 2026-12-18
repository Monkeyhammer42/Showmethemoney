/** Pure helpers for the Electoral Commission import (no database access, safe to unit test). */

/**
 * Parse CSV text into rows. Handles quoted fields that contain commas, doubled quotes and
 * line breaks (the Electoral Commission export has multi-line values in some rows, which a
 * line-by-line parser splits into broken half-rows).
 */
export function parseCSV(text: string): Record<string, string>[] {
  const records: string[][] = [];
  let fields: string[] = [];
  let current = "";
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else if (ch === "\r" || ch === "\n") {
        // Keep multi-line values on one line.
        if (!(ch === "\n" && src[i - 1] === "\r")) current += " ";
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      fields.push(current.trim());
      current = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      fields.push(current.trim());
      current = "";
      if (fields.some((f) => f.length > 0)) records.push(fields);
      fields = [];
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  if (fields.some((f) => f.length > 0)) records.push(fields);
  if (records.length < 2) return [];

  const headers = records[0].map((h) => h.trim());
  return records.slice(1).map((values) => {
    const row: Record<string, string> = {};
    for (let j = 0; j < headers.length; j++) row[headers[j]] = values[j] ?? "";
    return row;
  });
}

/**
 * True when the donation recipient is an individual (an MP, councillor, mayor, candidate…).
 * Parties, members' associations and third-party campaigners are organisations.
 */
export function isIndividualRecipient(entityType: string, doneeType: string): boolean {
  const t = (entityType || "").trim().toLowerCase();
  const d = (doneeType || "").trim().toLowerCase();
  if (t !== "regulated donee") return false;
  if (d.includes("association")) return false;
  return true;
}

