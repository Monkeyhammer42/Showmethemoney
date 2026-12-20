import { formatMoney, formatRecordTypeLabel } from "@/lib/format";

type T = { recordType: string; total: number; withAmount: number; records: number };

/** Totals across every record that matches the filters, not just the page on screen. */
export function AmountTotals({ totals, matching }: { totals?: T[]; matching: number }) {
  const shown = (totals ?? []).filter((t) => t.total > 0);
  if (!shown.length) return null;
  return (
    <div className="text-sm">
      <p className="font-bold">Totals across all {matching.toLocaleString("en-GB")} matching records (every page):</p>
      <ul className="mt-1 space-y-0.5">
        {shown.map((t) => (
          <li key={t.recordType}>
            {t.recordType === "donation" && (totals ?? []).some((x) => x.recordType === "public_funds") ? "Donations (not counting public funding)" : formatRecordTypeLabel(t.recordType)}: <strong>{formatMoney(t.total.toFixed(2))}</strong>
            {t.withAmount < t.records && (
              <span className="text-muted-foreground">
                {" "}
                (adds up the {t.withAmount.toLocaleString("en-GB")} of {t.records.toLocaleString("en-GB")} {t.records === 1 ? "record" : "records"} that state an amount)
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
