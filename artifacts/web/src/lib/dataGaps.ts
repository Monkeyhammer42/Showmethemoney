/**
 * Data gap labels for transparency when amounts or details are missing.
 * See Methodology page for full explanations.
 */

export type DisclosureStatus =
  | "disclosed"
  | "not_disclosed"
  | "below_threshold"
  | "not_available"
  | "spousal_not_disclosed";

const GAP_LABELS: Record<string, string> = {
  not_disclosed: "Value not disclosed",
  below_threshold: "Below reporting threshold",
  not_available: "Not publicly available",
  spousal_not_disclosed: "Spousal interests not disclosed",
};

/** Default label when amount is null and no reason is given. */
export const DEFAULT_AMOUNT_GAP_LABEL = "Amount not specified";

/**
 * Get the human-readable label for a data gap.
 * Used when amount is null or when disclosureNote/disclosureStatus indicates a specific reason.
 */
export function getDataGapLabel(opts?: {
  amount?: string | null;
  disclosureNote?: string | null;
  disclosureStatus?: string | null;
}): string {
  if (!opts) return DEFAULT_AMOUNT_GAP_LABEL;
  const note = (opts.disclosureNote || opts.disclosureStatus || "").toLowerCase();
  if (note.includes("threshold") || note.includes("below")) return GAP_LABELS.below_threshold;
  if (note.includes("spousal")) return GAP_LABELS.spousal_not_disclosed;
  if (note.includes("not available") || note.includes("not publicly")) return GAP_LABELS.not_available;
  if (note.includes("not disclosed") || note.includes("withheld")) return GAP_LABELS.not_disclosed;
  return DEFAULT_AMOUNT_GAP_LABEL;
}

export function formatAmountOrGap(amount: string | null | undefined, opts?: { disclosureNote?: string | null }): string {
  if (amount) {
    const numericAmount = parseFloat(String(amount).replace(/[^0-9.-]+/g, ""));
    if (!isNaN(numericAmount)) {
      return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 }).format(numericAmount);
    }
  }
  return getDataGapLabel({ amount: null, disclosureNote: opts?.disclosureNote });
}
