const gbp = (n: number) => `£${n.toLocaleString("en-GB", { maximumFractionDigits: 2 })}`;

/**
 * Some award values are not money paid to the supplier, and adding them up would mislead:
 *  - framework agreements and dynamic purchasing systems give the most that every buyer using
 *    them could spend in total (often billions);
 *  - one value shared by several suppliers on the same award is for all of them together;
 *  - token values (£1, £0) are used when the real value is not given.
 * For these the amount is left empty (so it is never counted) and the stated figure goes in a note.
 */
export function contractValueNote(o: { amount: number | null | undefined; method?: string | null; text?: string | null; suppliers?: number }): string | null {
  if (o.amount == null) return null;
  const method = (o.method ?? "").toLowerCase();
  const text = (o.text ?? "").toLowerCase();
  const callOff = method.includes("call-off") || /\bcall[- ]?offs?\b/.test(text.slice(0, 300));
  if (o.amount < 100)
    return `The notice gives ${gbp(o.amount)}. Notices sometimes give a token value when the real value is not stated, so it is not counted in any total on this site.`;
  if (!callOff && (/framework agreement|dynamic purchasing system/.test(method) || /framework agreement|framework for|dynamic purchasing system|\bdps\b/.test(text)))
    return `The notice gives ${gbp(o.amount)}. This is a framework agreement or dynamic purchasing system, so the figure is the most that could be spent by all buyers using it, not money paid to this supplier. It is not counted in any total on this site.`;
  if ((o.suppliers ?? 1) > 1)
    return `The notice gives ${gbp(o.amount)} for ${o.suppliers} suppliers together, not for this supplier alone. It is not counted in any total on this site.`;
  return null;
}
