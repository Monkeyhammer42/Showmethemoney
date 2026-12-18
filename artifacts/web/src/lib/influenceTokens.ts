/**
 * Visual + copy tokens for relationship edges (graph, trees, cards).
 * Aligns with UX_INFLUENCE_VISUALIZATION_PLAN.md
 */

export type RelationFamily = "money" | "interest" | "role" | "travel" | "appg" | "lobby" | "other";

const RELATION_MAP: Record<
  string,
  { label: string; family: RelationFamily }
> = {
  donated_to: { label: "Donation to", family: "money" },
  received_donation_from: { label: "Received donation from", family: "money" },
  has_interest_in: { label: "Declared interest in", family: "interest" },
  officer_of: { label: "Officer of", family: "role" },
  director_of: { label: "Director of", family: "role" },
  psc_of: { label: "Person with significant control", family: "role" },
  supports_appg: { label: "APPG role / support", family: "appg" },
  sponsored_travel_for: { label: "Sponsored travel", family: "travel" },
  lobbied_by: { label: "Lobbied by", family: "lobby" },
  associated_with: { label: "Associated with", family: "other" },
};

export const FAMILY_STYLES: Record<
  RelationFamily,
  { chip: string; line: string; dot: string; ring: string }
> = {
  money: {
    chip: "bg-teal-100 text-teal-900 border-teal-200 dark:bg-teal-950/60 dark:text-teal-100 dark:border-teal-800",
    line: "bg-teal-500 dark:bg-teal-400",
    dot: "bg-teal-500",
    ring: "ring-teal-500/30",
  },
  interest: {
    chip: "bg-indigo-100 text-indigo-900 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-100 dark:border-indigo-800",
    line: "bg-indigo-500 dark:bg-indigo-400",
    dot: "bg-indigo-500",
    ring: "ring-indigo-500/30",
  },
  role: {
    chip: "bg-slate-200 text-slate-900 border-slate-300 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-600",
    line: "bg-slate-500 dark:bg-slate-400",
    dot: "bg-slate-500",
    ring: "ring-slate-500/30",
  },
  travel: {
    chip: "bg-amber-100 text-amber-950 border-amber-200 dark:bg-amber-950/50 dark:text-amber-100 dark:border-amber-800",
    line: "bg-amber-500 dark:bg-amber-400",
    dot: "bg-amber-500",
    ring: "ring-amber-500/30",
  },
  appg: {
    chip: "bg-violet-100 text-violet-900 border-violet-200 dark:bg-violet-950/60 dark:text-violet-100 dark:border-violet-800",
    line: "bg-violet-500 dark:bg-violet-400",
    dot: "bg-violet-500",
    ring: "ring-violet-500/30",
  },
  lobby: {
    chip: "bg-orange-100 text-orange-950 border-orange-200 dark:bg-orange-950/50 dark:text-orange-100 dark:border-orange-800",
    line: "bg-orange-500 dark:bg-orange-400",
    dot: "bg-orange-500",
    ring: "ring-orange-500/30",
  },
  other: {
    chip: "bg-muted text-foreground border-border",
    line: "bg-muted-foreground/50",
    dot: "bg-muted-foreground",
    ring: "ring-muted-foreground/20",
  },
};

export function getRelationVisual(relationType: string) {
  const key = relationType.toLowerCase();
  const mapped = RELATION_MAP[key] ?? {
    label: humanizeRelationType(relationType),
    family: "other" as RelationFamily,
  };
  const styles = FAMILY_STYLES[mapped.family];
  return {
    friendlyLabel: mapped.label,
    family: mapped.family,
    chipClass: styles.chip,
    lineClass: styles.line,
    dotClass: styles.dot,
    nodeRingClass: styles.ring,
  };
}

function humanizeRelationType(s: string) {
  return s
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function edgeLineStyle(directness: string): "solid" | "dashed" {
  return directness === "direct" ? "solid" : "dashed";
}

/**
 * Short human-readable direction for graph edge tooltips (who → who, money flow where relevant).
 */
export function describeEdgeDirection(
  relationType: string,
  sourceName: string,
  targetName: string,
): string {
  const r = relationType.toLowerCase();
  if (r === "donated_to") return `Donation: ${sourceName} → ${targetName}`;
  if (r === "received_donation_from") return `Donation: ${targetName} → ${sourceName}`;
  if (r === "has_interest_in") return `Declared: ${sourceName} → ${targetName}`;
  if (r === "officer_of" || r === "director_of" || r === "psc_of") return `Role: ${sourceName} → ${targetName}`;
  if (r === "supports_appg") return `APPG link: ${sourceName} ↔ ${targetName}`;
  if (r === "sponsored_travel_for") return `Travel: ${sourceName} → ${targetName}`;
  if (r === "lobbied_by") return `Lobbying: ${targetName} ← ${sourceName}`;
  if (r === "associated_with") return `Link: ${sourceName} ↔ ${targetName}`;
  return `${sourceName} → ${targetName}`;
}

export function reviewStatusShort(status: string): string {
  const m: Record<string, string> = {
    unreviewed: "Unreviewed",
    auto_ingested: "Official register (not individually reviewed)",
    human_checked: "Reviewed",
    disputed: "Disputed",
    corrected: "Corrected",
  };
  return m[status] ?? status;
}

export function confidenceShort(band: string): string {
  const b = band.toLowerCase();
  if (b === "high") return "High confidence";
  if (b === "medium") return "Medium confidence";
  if (b === "low") return "Low confidence";
  return band;
}

/** Influence tree: map free-text relation hints to family for connector colour */
export function inferFamilyFromHint(hint: string | null | undefined): RelationFamily {
  if (!hint) return "money";
  const h = hint.toLowerCase();
  if (h.includes("interest") || h.includes("register")) return "interest";
  if (h.includes("travel")) return "travel";
  if (h.includes("appg")) return "appg";
  if (h.includes("donat")) return "money";
  return "money";
}
