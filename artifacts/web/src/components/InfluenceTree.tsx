import * as React from "react";
import { Badge, Card } from "@/components/shared";

type InfluenceNode = {
  id: string;
  name: string;
  subtitle?: string | null;
};

type InfluenceChild = {
  id: string;
  name: string;
  subtitle?: string | null;
  relationLabel?: string | null;
  amountLabel?: string | null;
  volatilityLabel?: string | null;
  evidenceBand?: "High" | "Medium" | "Low" | null;
  href?: string;
};

type InfluenceTreeProps = {
  root: InfluenceNode;
  children: InfluenceChild[];
  title?: string;
};

export function InfluenceTree({ root, children, title }: InfluenceTreeProps) {
  if (!children.length) return null;

  return (
    <Card className="p-5 mb-10">
      {title && (
        <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-4">
          {title}
        </h3>
      )}

      <div className="flex flex-col items-center">
        {/* Root node */}
        <div className="relative flex flex-col items-center">
          <div className="px-4 py-2 rounded-full bg-slate-900 text-white text-sm font-semibold shadow-sm">
            {root.name}
          </div>
          {root.subtitle && (
            <div className="mt-1 text-xs text-muted-foreground text-center max-w-xs">
              {root.subtitle}
            </div>
          )}
          {/* Downward line */}
          <div className="h-6 w-px bg-slate-300 mt-3" />
        </div>

        {/* Children row */}
        <div className="relative w-full mt-2">
          {/* Horizontal line */}
          <div className="absolute left-4 right-4 top-3 h-px bg-slate-300" />

          <div className="relative flex flex-wrap justify-center gap-6">
            {children.map((child) => {
              const content = (
                <div className="min-w-[180px] max-w-xs">
                  <div className="flex flex-col items-center">
                    {/* Vertical connector from horizontal line */}
                    <div className="h-3 w-px bg-slate-300 mb-2" />

                    <div
                      className="px-3 py-2 rounded-xl border border-slate-200 bg-white shadow-sm w-full"
                      title="Evidence-backed link derived from ingested canonical records (and declared interests where available). Not a legal finding."
                    >
                      <div className="text-sm font-semibold text-foreground text-center">
                        {child.name}
                      </div>
                      {child.subtitle && (
                        <div className="mt-0.5 text-xs text-muted-foreground text-center line-clamp-1">
                          {child.subtitle}
                        </div>
                      )}
                      {child.evidenceBand && (
                        <div className="mt-1 flex justify-center">
                          <Badge
                            variant={
                              child.evidenceBand === "High"
                                ? "success"
                                : child.evidenceBand === "Medium"
                                  ? "warning"
                                  : "neutral"
                            }
                            title="Confidence heatmap label for this relationship (computed descriptively)."
                          >
                            Evidence: {child.evidenceBand}
                          </Badge>
                        </div>
                      )}
                      {child.amountLabel && (
                        <div className="mt-2 text-xs font-semibold text-emerald-700 text-center">
                          {child.amountLabel}
                        </div>
                      )}
                      {child.volatilityLabel && (
                        <div className="mt-1 text-[11px] text-muted-foreground text-center">
                          {child.volatilityLabel === "Recurring" ? "Recurring link over time" : "Single instance link"}
                        </div>
                      )}
                      {child.relationLabel && (
                        <div className="mt-1 text-[11px] text-muted-foreground text-center">
                          {child.relationLabel}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );

              return (
                <div key={child.id}>
                  {child.href ? (
                    <a
                      href={child.href}
                      className="group block hover:-translate-y-0.5 transition-transform"
                    >
                      {content}
                    </a>
                  ) : (
                    content
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </Card>
  );
}

