import * as React from "react";
import { Link } from "wouter";
import { Card, Badge } from "@/components/shared";
import { getPersonRoute, getOrganisationRoute } from "@/lib/routes";
import { formatMoney } from "@/lib/format";

type NodeType = "person" | "organisation";

type ChildNode = {
  id: number;
  name: string;
  slug: string;
  type: NodeType;
  relationLabel?: string;
  amount?: string;
};

export function InfluenceTree({
  root,
  children,
  title,
}: {
  root: { id: number; name: string; slug: string; type: NodeType };
  children: ChildNode[];
  title?: string;
}) {
  if (!children || children.length === 0) {
    return null;
  }

  const rootHref =
    root.type === "person"
      ? getPersonRoute(root.slug)
      : getOrganisationRoute(root.slug);

  const getChildHref = (c: ChildNode) =>
    c.type === "person" ? getPersonRoute(c.slug) : getOrganisationRoute(c.slug);

  return (
    <Card className="p-5 mb-10">
      {title && (
        <div className="mb-4 text-sm font-medium text-foreground flex items-center justify-between">
          <span>{title}</span>
          <Badge variant="neutral">Influence tree</Badge>
        </div>
      )}

      <div className="flex flex-col md:flex-row md:items-stretch gap-6">
        {/* Root node */}
        <div className="md:w-1/3">
          <div className="relative flex items-center justify-center h-full">
            <div className="text-center">
              <Badge variant="outline" className="uppercase text-[10px] mb-2">
                {root.type === "person" ? "Person" : "Organisation"}
              </Badge>
              <Link
                href={rootHref}
                className="block text-lg font-semibold text-foreground hover:text-primary hover:underline"
              >
                {root.name}
              </Link>
            </div>
            {/* vertical connector line for desktop */}
            <div className="hidden md:block absolute right-0 top-1/2 w-8 border-t border-dashed border-border translate-x-4" />
          </div>
        </div>

        {/* Children column */}
        <div className="md:flex-1">
          <div className="relative">
            {/* vertical backbone line */}
            <div className="hidden md:block absolute left-0 top-0 bottom-0 border-l border-dashed border-border" />
            <div className="space-y-4 md:pl-6">
              {children.map((c) => (
                <div key={c.id} className="relative pl-0 md:pl-4">
                  {/* horizontal connector from backbone to node */}
                  <div className="hidden md:block absolute left-0 top-1/2 w-4 border-t border-dashed border-border" />
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <Badge
                        variant="outline"
                        className="uppercase text-[10px] mb-1"
                      >
                        {c.type === "person" ? "Person" : "Organisation"}
                      </Badge>
                      <Link
                        href={getChildHref(c)}
                        className="text-sm font-medium text-foreground hover:text-primary hover:underline"
                      >
                        {c.name}
                      </Link>
                      {c.relationLabel && (
                        <div className="text-xs text-muted-foreground mt-0.5">
                          {c.relationLabel}
                        </div>
                      )}
                    </div>
                    {c.amount && (
                      <div className="text-sm font-semibold text-emerald-700">
                        {formatMoney(c.amount)}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="mt-3 text-xs text-muted-foreground">
        Each branch shows a direct link backed by public records. Click through
        to see the underlying records and sources.
      </div>
    </Card>
  );
}
