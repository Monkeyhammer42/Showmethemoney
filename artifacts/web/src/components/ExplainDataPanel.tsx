import * as React from "react";
import { Card, SectionHeading, SourceLink, Badge } from "@/components/shared";

type ExplainDataPanelProps = {
  sources: Array<{
    id: number;
    name: string;
    url?: string | null;
  }>;
  note?: string;
  confidenceDecay?: {
    label: string;
    level: "Low" | "Medium" | "High";
    description?: string;
  };
  provenance?: {
    recordId?: number;
    sourceId?: number;
    rawSourceRowId?: number | null;
    rawCreatedAt?: string | null;
    recordDate?: string | null;
  };
  extractionVsSource?: {
    extractedSummary: string;
    rawSnippet: string | null;
  };
};

export default function ExplainDataPanel({ sources, note, confidenceDecay, provenance, extractionVsSource }: ExplainDataPanelProps) {
  if (!sources || sources.length === 0) {
    return null;
  }

  const uniqueSources = Array.from(
    new Map(sources.map((s) => [s.id, s])).values()
  );

  return (
    <Card className="p-6 mt-10 border border-dashed border-blue-200 bg-blue-50/60">
      <SectionHeading className="mb-3">Sources</SectionHeading>
      <p className="text-sm text-muted-foreground mb-4">
        Built from public records. Each link leads to the original source you can verify.
      </p>
      {confidenceDecay && (
        <div className="mb-4 flex flex-wrap gap-2 items-center">
          <Badge
            variant={confidenceDecay.level === "High" ? "danger" : confidenceDecay.level === "Medium" ? "warning" : "neutral"}
          >
            {confidenceDecay.label}
          </Badge>
        </div>
      )}
      {note && (
        <p className="text-xs text-muted-foreground mb-4 italic">
          {note}
        </p>
      )}

      {(provenance || extractionVsSource?.rawSnippet) && (
        <div className="mt-4 space-y-4">
          {provenance && (
            <div>
              <div className="text-sm font-semibold text-foreground">Provenance chain</div>
              <div className="mt-2 text-xs text-muted-foreground space-y-1">
                <div>1) Source document (linked record source)</div>
                <div>
                  2) Raw filing row: {provenance.rawSourceRowId != null ? `#${provenance.rawSourceRowId}` : "not available"}{" "}
                  {provenance.rawCreatedAt ? `(${provenance.rawCreatedAt})` : ""}
                </div>
                <div>
                  3) Extracted canonical record: {provenance.recordId != null ? `#${provenance.recordId}` : "record"}{" "}
                  {provenance.recordDate ? `(${provenance.recordDate})` : ""}
                </div>
              </div>
            </div>
          )}

          {extractionVsSource && (
            <div>
              <div className="text-sm font-semibold text-foreground">What we read from the source</div>
              <div className="mt-1 text-xs text-muted-foreground">
                Read as: <span className="font-medium">{extractionVsSource.extractedSummary}</span>
              </div>
              <div className="mt-3">
                {extractionVsSource.rawSnippet ? (
                  <details>
                  <summary className="cursor-pointer text-sm link">Show the row exactly as the source gave it (technical)</summary>
                  <pre tabIndex={0} aria-label="Original source data" className="bg-slate-900 text-white text-xs leading-relaxed p-4 rounded-lg overflow-auto max-h-64 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                    {extractionVsSource.rawSnippet}
                  </pre>
                  </details>
                ) : (
                  <div className="text-sm text-muted-foreground italic">No raw snippet stored for this record.</div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
      <div className="space-y-2">
        {uniqueSources.map((source) => (
          <SourceLink
            key={source.id}
            id={source.id}
            name={source.name}
            externalUrl={source.url ?? undefined}
          />
        ))}
      </div>
    </Card>
  );
}

