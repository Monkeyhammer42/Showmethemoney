import * as React from "react";
import { Badge, Card } from "@/components/shared";
import { FAMILY_STYLES, inferFamilyFromHint, type RelationFamily } from "@/lib/influenceTokens";
import { getEntityRouteFromParts } from "@/lib/routes";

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
  scope?: "westminster" | "local" | "companies_house";
  edgeStrength?: number | null;
};

type InfluenceTreeProps = {
  root: InfluenceNode;
  children: InfluenceChild[];
  title?: string;
};

type SecondHopItem = {
  id: number;
  name: string;
  slug: string;
  entityType: "person" | "organisation";
  amountLabel?: string | null;
  relationLabel?: string | null;
};

const LEGEND: Array<{ family: RelationFamily; label: string }> = [
  { family: "money", label: "Donations / money" },
  { family: "interest", label: "Declared interests" },
];

export function InfluenceTree({ root, children, title }: InfluenceTreeProps) {
  if (!children.length) return null;

  const [activeScope, setActiveScope] = React.useState<"westminster" | "local" | "companies_house">("westminster");
  const [expandedId, setExpandedId] = React.useState<string | null>(null);
  const [showAll, setShowAll] = React.useState(false);
  const [secondHopById, setSecondHopById] = React.useState<Record<string, SecondHopItem[]>>({});
  const [secondHopLoading, setSecondHopLoading] = React.useState<Record<string, boolean>>({});
  const [secondHopError, setSecondHopError] = React.useState<Record<string, string | null>>({});

  const withScope = React.useMemo(
    () =>
      children.map((c) => ({
        ...c,
        scope: c.scope ?? "westminster",
      })),
    [children],
  );

  const scopeCounts = React.useMemo(
    () => ({
      westminster: withScope.filter((c) => c.scope === "westminster").length,
      local: withScope.filter((c) => c.scope === "local").length,
      companies_house: withScope.filter((c) => c.scope === "companies_house").length,
    }),
    [withScope],
  );

  const scopedChildren = React.useMemo(
    () => withScope.filter((c) => c.scope === activeScope),
    [withScope, activeScope],
  );

  const visibleChildren = React.useMemo(
    () => (showAll ? scopedChildren : scopedChildren.slice(0, 6)),
    [scopedChildren, showAll],
  );

  const edgeStrengths = React.useMemo(
    () =>
      scopedChildren.map((c, i) => {
        if (typeof c.edgeStrength === "number" && Number.isFinite(c.edgeStrength)) return c.edgeStrength;
        const amt = c.amountLabel?.match(/£([\d,]+)/)?.[1]?.replace(/,/g, "");
        if (amt) {
          const n = Number(amt);
          if (Number.isFinite(n) && n > 0) return n;
        }
        return scopedChildren.length - i;
      }),
    [scopedChildren],
  );

  const maxEdgeStrength = Math.max(...edgeStrengths, 1);

  function getEdgeWidthClass(index: number): string {
    const ratio = edgeStrengths[index] / maxEdgeStrength;
    if (ratio >= 0.66) return "w-1.5";
    if (ratio >= 0.33) return "w-1";
    return "w-0.5";
  }

  const scopeOptions: Array<{ key: "westminster" | "local" | "companies_house"; label: string; count: number }> = [
    { key: "westminster", label: "Westminster", count: scopeCounts.westminster },
    { key: "local", label: "Local council", count: scopeCounts.local },
    { key: "companies_house", label: "Companies House", count: scopeCounts.companies_house },
  ];

  function getSecondHopUrl(href?: string): { url: string; kind: "person" | "organisation"; slug: string } | null {
    if (!href) return null;
    const orgMatch = href.match(/^\/organisation\/([^/?#]+)/i);
    if (orgMatch?.[1]) {
      return {
        url: `/api/organisations/${encodeURIComponent(orgMatch[1])}/second-hop?limit=4`,
        kind: "organisation",
        slug: orgMatch[1],
      };
    }
    const personMatch = href.match(/^\/person\/([^/?#]+)/i);
    if (personMatch?.[1]) {
      return {
        url: `/api/people/${encodeURIComponent(personMatch[1])}/second-hop?limit=4`,
        kind: "person",
        slug: personMatch[1],
      };
    }
    return null;
  }

  async function loadSecondHopFallback(kind: "person" | "organisation", slug: string): Promise<SecondHopItem[]> {
    if (kind === "organisation") {
      const res = await fetch(`/api/organisations/${encodeURIComponent(slug)}`);
      if (!res.ok) return [];
      const data = (await res.json()) as {
        donationInsights?: {
          topRecipients?: Array<{
            personId: number;
            personName: string;
            personSlug: string;
            totalAmount: string;
            relationLabel?: string;
            hasInterest?: boolean;
          }>;
        };
      };
      const recipients = data.donationInsights?.topRecipients ?? [];
      return recipients.slice(0, 4).map((r) => ({
        id: r.personId,
        name: r.personName,
        slug: r.personSlug,
        entityType: "person",
        amountLabel: r.totalAmount,
        relationLabel: r.relationLabel ?? (r.hasInterest ? "Donations and declared interests" : "Donations"),
      }));
    }

    const res = await fetch(`/api/people/${encodeURIComponent(slug)}/insights`);
    if (!res.ok) return [];
    const data = (await res.json()) as {
      topDonors?: Array<{
        organisationId: number;
        organisationName: string;
        organisationSlug: string;
        totalAmount: string;
        relationLabel?: string;
        hasInterest?: boolean;
      }>;
    };
    const donors = data.topDonors ?? [];
    return donors.slice(0, 4).map((d) => ({
      id: d.organisationId,
      name: d.organisationName,
      slug: d.organisationSlug,
      entityType: "organisation",
      amountLabel: d.totalAmount,
      relationLabel: d.relationLabel ?? (d.hasInterest ? "Donations and declared interests" : "Donations"),
    }));
  }

  async function loadSecondHop(child: InfluenceChild) {
    const key = child.id;
    if (secondHopById[key] || secondHopLoading[key]) return;
    const target = getSecondHopUrl(child.href);
    if (!target) {
      setSecondHopById((prev) => ({ ...prev, [key]: [] }));
      return;
    }

    setSecondHopLoading((prev) => ({ ...prev, [key]: true }));
    setSecondHopError((prev) => ({ ...prev, [key]: null }));
    try {
      const res = await fetch(target.url);
      if (res.ok) {
        const data = (await res.json()) as { items?: SecondHopItem[] };
        setSecondHopById((prev) => ({ ...prev, [key]: data.items ?? [] }));
        return;
      }

      // Backward-compatible fallback if second-hop endpoints are not deployed yet.
      if (res.status === 404 || res.status === 405) {
        const fallbackItems = await loadSecondHopFallback(target.kind, target.slug);
        setSecondHopById((prev) => ({ ...prev, [key]: fallbackItems }));
        return;
      }

      throw new Error("Unable to load linked entities");
    } catch {
      setSecondHopError((prev) => ({ ...prev, [key]: "Could not load second-hop links." }));
    } finally {
      setSecondHopLoading((prev) => ({ ...prev, [key]: false }));
    }
  }

  return (
    <Card className="p-5 mb-10 border-border/80 shadow-sm overflow-hidden">
      {title && (
        <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-1">{title}</h3>
      )}
      <p className="text-xs text-muted-foreground mb-4 max-w-2xl">
        Hub shows this person; each card is an organisation linked via ingested records. Coloured connectors match link type.
      </p>
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Scope</span>
        {scopeOptions.map((scope) => {
          const disabled = scope.count === 0;
          const active = activeScope === scope.key;
          return (
            <button
              key={scope.key}
              type="button"
              onClick={() => !disabled && setActiveScope(scope.key)}
              disabled={disabled}
              className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                active
                  ? "border-primary bg-primary/10 text-primary"
                  : disabled
                    ? "border-border/50 text-muted-foreground/60 cursor-not-allowed"
                    : "border-border text-muted-foreground hover:text-foreground hover:border-primary/30"
              }`}
            >
              {scope.label} ({scope.count})
            </button>
          );
        })}
      </div>

      <div className="flex flex-col items-center">
        <div className="relative flex flex-col items-center">
          <div className="px-5 py-2.5 rounded-full bg-gradient-to-br from-slate-800 to-slate-900 text-white text-sm font-semibold shadow-md ring-2 ring-slate-700/30">
            {root.name}
          </div>
          {root.subtitle && (
            <div className="mt-1.5 text-xs text-muted-foreground text-center max-w-md">{root.subtitle}</div>
          )}
          <div className="h-7 w-px bg-gradient-to-b from-slate-400 to-slate-300 mt-3" />
        </div>

        <div className="relative w-full mt-1">
          <div className="absolute left-[8%] right-[8%] top-[11px] h-px bg-gradient-to-r from-transparent via-slate-300 to-transparent md:block hidden" />
          <div className="relative flex flex-wrap justify-center gap-x-8 gap-y-10 pt-2">
            {visibleChildren.map((child, idx) => {
              const family = inferFamilyFromHint(child.subtitle ?? child.relationLabel);
              const line = FAMILY_STYLES[family].line;
              const isExpanded = expandedId === child.id;
              const content = (
                <div className="min-w-[188px] max-w-[220px]">
                  <div className="flex flex-col items-center">
                    <div className={`h-4 ${getEdgeWidthClass(idx)} rounded-full ${line}`} />
                    <div
                      className="mt-1 w-full rounded-2xl border-2 border-border/60 bg-card px-3 py-3 shadow-sm hover:shadow-md hover:border-primary/25 transition-all"
                      title="Evidence-backed link from ingested records. Not a legal finding."
                    >
                      <div className="text-sm font-semibold text-foreground text-center leading-snug">{child.name}</div>
                      {child.subtitle && (
                        <div className="mt-1 text-xs text-muted-foreground text-center line-clamp-2">
                          {child.subtitle}
                        </div>
                      )}
                      {child.evidenceBand && (
                        <div className="mt-2 flex justify-center">
                          <Badge
                            variant={
                              child.evidenceBand === "High"
                                ? "success"
                                : child.evidenceBand === "Medium"
                                  ? "warning"
                                  : "neutral"
                            }
                          >
                            {child.evidenceBand}
                          </Badge>
                        </div>
                      )}
                      {child.amountLabel && (
                        <div className="mt-2 text-xs font-semibold tabular-nums text-teal-700 dark:text-teal-400 text-center">
                          {child.amountLabel}
                        </div>
                      )}
                      {child.volatilityLabel && (
                        <div className="mt-1 text-[11px] text-muted-foreground text-center">
                          {child.volatilityLabel === "Recurring" ? "Recurring over time" : "Single instance"}
                        </div>
                      )}
                      {child.relationLabel && (
                        <div className="mt-1 text-[11px] text-center text-muted-foreground">{child.relationLabel}</div>
                      )}
                      <div className="mt-2 flex justify-center">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (!isExpanded) void loadSecondHop(child);
                            setExpandedId(isExpanded ? null : child.id);
                          }}
                          className="text-[11px] font-medium text-primary hover:underline"
                        >
                          {isExpanded ? "Hide details" : "Show details"}
                        </button>
                      </div>
                      {isExpanded && (
                        <div className="mt-2 rounded-xl border border-border/60 bg-muted/30 p-2 text-[11px] text-muted-foreground space-y-1">
                          <div>Scope: {child.scope === "westminster" ? "Westminster" : child.scope === "local" ? "Local council" : "Companies House"}</div>
                          <div>Edge type: {family}</div>
                          <div>Strength: {edgeStrengths[idx] === maxEdgeStrength ? "High" : "Medium/low"} (relative)</div>
                          <div className="pt-1 border-t border-border/50 mt-1">
                            <div className="font-medium text-foreground mb-1">Second hop</div>
                            {secondHopLoading[child.id] && <div>Loading linked entities...</div>}
                            {!secondHopLoading[child.id] && secondHopError[child.id] && (
                              <div className="text-amber-700 dark:text-amber-400">{secondHopError[child.id]}</div>
                            )}
                            {!secondHopLoading[child.id] &&
                              !secondHopError[child.id] &&
                              (secondHopById[child.id]?.length ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {secondHopById[child.id].map((item) => (
                                    <a
                                      key={`${item.entityType}-${item.id}`}
                                      href={getEntityRouteFromParts(item.entityType, item.slug)}
                                      className="inline-flex items-center rounded-full border border-border bg-background px-2 py-0.5 text-[11px] text-foreground hover:border-primary/40 hover:text-primary"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      {item.name}
                                    </a>
                                  ))}
                                </div>
                              ) : (
                                <div>No linked entities found.</div>
                              ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );

              return (
                <div key={child.id}>
                  {child.href ? (
                    <a href={child.href} className="group block hover:-translate-y-0.5 transition-transform">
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
        {scopedChildren.length > 6 && (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="mt-5 text-sm font-medium text-primary hover:underline"
          >
            {showAll ? "Show fewer connections" : `Show ${scopedChildren.length - 6} more connections`}
          </button>
        )}
      </div>

      <div className="mt-8 pt-4 border-t border-border/50 flex flex-wrap gap-4 text-[11px] text-muted-foreground">
        <span className="font-semibold text-foreground">Key:</span>
        {LEGEND.map(({ family, label }) => (
          <span key={family} className="inline-flex items-center gap-1.5">
            <span className={`w-6 h-1 rounded-full ${FAMILY_STYLES[family].line}`} />
            {label}
          </span>
        ))}
      </div>
    </Card>
  );
}
