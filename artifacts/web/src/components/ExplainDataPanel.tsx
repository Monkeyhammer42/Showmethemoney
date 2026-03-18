import * as React from "react";
import { Card, SectionHeading, SourceLink } from "@/components/shared";

type ExplainDataPanelProps = {
  sources: Array<{
    id: number;
    name: string;
    url?: string | null;
  }>;
  note?: string;
};

export default function ExplainDataPanel({ sources, note }: ExplainDataPanelProps) {
  if (!sources || sources.length === 0) {
    return null;
  }

  const uniqueSources = Array.from(
    new Map(sources.map((s) => [s.id, s])).values()
  );

  return (
    <Card className="p-6 mt-10 border border-dashed border-blue-200 bg-blue-50/60">
      <SectionHeading className="mb-3">Where does this come from?</SectionHeading>
      <p className="text-sm text-muted-foreground mb-4">
        This page is built from public records and documents. Each link below
        points to a source entry you can inspect yourself.
      </p>
      {note && (
        <p className="text-xs text-muted-foreground mb-4 italic">
          {note}
        </p>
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

