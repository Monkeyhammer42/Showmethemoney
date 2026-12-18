import * as React from "react";

export type RawDetailItem = { label: string; value: React.ReactNode; fullWidth?: boolean };

/** Avoid `[object Object]` — show primitives as text, structures as formatted JSON or UI. */
export function formatValueForDisplay(v: unknown): React.ReactNode {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) {
    if (v.length === 0) return "—";
    if (v.every((x) => x === null || ["string", "number", "boolean"].includes(typeof x))) {
      return v.map((x) => (x === null ? "—" : String(x))).join(", ");
    }
    return (
      <pre tabIndex={0} aria-label="Original source data" className="text-xs font-mono whitespace-pre-wrap break-words bg-muted/40 p-3 rounded-md border border-border max-h-80 overflow-auto">
        {JSON.stringify(v, null, 2)}
      </pre>
    );
  }
  if (typeof v === "object") {
    return (
      <pre tabIndex={0} aria-label="Original source data" className="text-xs font-mono whitespace-pre-wrap break-words bg-muted/40 p-3 rounded-md border border-border max-h-96 overflow-auto">
        {JSON.stringify(v, null, 2)}
      </pre>
    );
  }
  return String(v);
}

function formatRmfiCategory(c: Record<string, unknown>): React.ReactNode {
  const name = typeof c.name === "string" ? c.name : "";
  const num = typeof c.number === "string" ? c.number : "";
  const type = typeof c.type === "string" ? c.type : "";
  const line = [name, num && `(${num})`, type].filter(Boolean).join(" ");
  return line || formatValueForDisplay(c);
}

function formatRmfiMember(m: Record<string, unknown>): React.ReactNode {
  const parts = [
    typeof m.nameDisplayAs === "string" ? m.nameDisplayAs : null,
    typeof m.house === "string" ? m.house : null,
    typeof m.memberFrom === "string" ? m.memberFrom : null,
    typeof m.party === "string" ? m.party : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : formatValueForDisplay(m);
}

/** Parliament interests API (RMFI) — expand category, member, fields[], links[]. */
export function tryFormatRmfiInterestPayload(parsed: Record<string, unknown>): RawDetailItem[] | null {
  if (!Array.isArray(parsed.fields)) return null;

  const items: RawDetailItem[] = [];

  if (parsed.id !== undefined && parsed.id !== null) {
    items.push({ label: "Id", value: String(parsed.id) });
  }
  if (typeof parsed.summary === "string") {
    items.push({ label: "Summary", value: parsed.summary });
  }
  if (parsed.registrationDate) {
    items.push({ label: "Registration Date", value: String(parsed.registrationDate) });
  }
  if (parsed.publishedDate) {
    items.push({ label: "Published Date", value: String(parsed.publishedDate) });
  }
  if (parsed.parentInterestId !== undefined && parsed.parentInterestId !== null) {
    items.push({ label: "Parent Interest Id", value: String(parsed.parentInterestId) });
  }

  if (parsed.category && typeof parsed.category === "object" && parsed.category !== null) {
    items.push({ label: "Category", value: formatRmfiCategory(parsed.category as Record<string, unknown>) });
  }
  if (parsed.member && typeof parsed.member === "object" && parsed.member !== null) {
    items.push({ label: "Member", value: formatRmfiMember(parsed.member as Record<string, unknown>) });
  }

  items.push({
    label: "Fields",
    fullWidth: true,
    value: (
      <ul className="space-y-3 text-sm">
        {(parsed.fields as unknown[]).map((f, i) => {
          if (f && typeof f === "object" && f !== null && "name" in f) {
            const row = f as { name: string; value?: unknown; description?: string };
            const val =
              row.value === null || row.value === undefined
                ? "—"
                : typeof row.value === "boolean"
                  ? row.value
                    ? "Yes"
                    : "No"
                  : String(row.value);
            return (
              <li key={i} className="border-b border-border/50 pb-3 last:border-0">
                <div className="font-semibold text-foreground">{row.name}</div>
                {row.description ? (
                  <div className="text-xs text-muted-foreground mt-0.5">{row.description}</div>
                ) : null}
                <div className="mt-1 text-foreground whitespace-pre-wrap">{val}</div>
              </li>
            );
          }
          return (
            <li key={i} className="text-xs">
              {formatValueForDisplay(f)}
            </li>
          );
        })}
      </ul>
    ),
  });

  if (Array.isArray(parsed.links) && parsed.links.length > 0) {
    items.push({
      label: "Links",
      fullWidth: true,
      value: (
        <ul className="text-sm space-y-2">
          {(parsed.links as unknown[]).map((l, i) => {
            if (l && typeof l === "object" && l !== null && "href" in l) {
              const link = l as { rel?: string; href?: string; method?: string };
              return (
                <li key={i}>
                  <span className="text-muted-foreground">{link.rel ?? "link"}</span>
                  {link.href ? (
                    <>
                      {": "}
                      <a
                        href={link.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary underline break-all"
                      >
                        {link.href}
                      </a>
                      {link.method ? ` (${link.method})` : ""}
                    </>
                  ) : null}
                </li>
              );
            }
            return (
              <li key={i} className="text-xs">
                {formatValueForDisplay(l)}
              </li>
            );
          })}
        </ul>
      ),
    });
  }

  if (Array.isArray(parsed.updatedDates) && parsed.updatedDates.length > 0) {
    items.push({
      label: "Updated Dates",
      value: (parsed.updatedDates as unknown[]).map(String).join(", "),
    });
  }

  if ("rectified" in parsed) {
    items.push({ label: "Rectified", value: String(parsed.rectified) });
  }

  return items;
}

function fmtKey(k: string): string {
  return k.replace(/([A-Z])/g, " $1").replace(/^./, (s) => s.toUpperCase()).trim();
}

/** Build key/value rows from parsed raw JSON (EC CSV row, RMFI, or generic). */
export function parsedRawDataToDetailItems(parsed: Record<string, unknown>): RawDetailItem[] {
  const rmfi = tryFormatRmfiInterestPayload(parsed);
  if (rmfi) return rmfi;

  const isEC = "ECRef" in parsed || "RegulatedEntityName" in parsed;
  const isRmfiShape = "member" in parsed || "category" in parsed || "fields" in parsed;
  if (!isEC && !isRmfiShape) {
    return Object.entries(parsed)
      .filter(([, v]) => v !== null && v !== undefined && v !== "")
      .map(([k, v]) => ({ label: fmtKey(k), value: formatValueForDisplay(v) }));
  }

  return Object.entries(parsed)
    .filter(([, v]) => {
      if (v === null || v === undefined) return false;
      if (typeof v === "string") return v.trim() !== "";
      if (typeof v === "object") return true;
      return true;
    })
    .map(([k, v]) => ({ label: fmtKey(k), value: formatValueForDisplay(v) }));
}
