import crypto from "node:crypto";

function norm(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Stable hash for APPG officer lines (appg_entry_v1). */
export function appgOfficerExternalId(
  appgName: string,
  officerName: string,
  role: string,
  dateIso: string,
): string {
  const payload = `${norm(appgName)}|officer|${norm(officerName)}|${norm(role)}|${dateIso}`;
  return crypto.createHash("sha256").update(payload, "utf8").digest("hex").slice(0, 40);
}

/** Stable hash for APPG support lines (appg_entry_v1). */
export function appgSupportExternalId(
  appgName: string,
  provider: string,
  supportType: string,
  value: string | undefined,
  dateIso: string,
): string {
  const payload = `${norm(appgName)}|support|${norm(provider)}|${norm(supportType)}|${value ?? ""}|${dateIso}`;
  return crypto.createHash("sha256").update(payload, "utf8").digest("hex").slice(0, 40);
}

export function appgDateIso(d: Date | null | undefined): string {
  if (!d || Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}
