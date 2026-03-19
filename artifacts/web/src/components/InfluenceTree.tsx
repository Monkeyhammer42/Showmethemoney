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

  function getEdgeStrokeWidth(index: number): number {
    const ratio = edgeStrengths[index] / maxEdgeStrength;
    if (ratio >= 0.66) return 4;
    if (ratio >= 0.33) return 2.5;
    return 1.5;
  }

  const scopeOptions: Array<{ key: "westminster" | "local" | "companies_house"; label: string; count: number }> = [
    { key: "westminster", label: "Westminster", count: scopeCounts.westminster },
    { key: "local", label: "Local council", count: scopeCounts.local },
    { key: "companies_house", label: "Companies House", count: scopeCounts.companies_house },
  ];
  const rootPoint = { x: 50, y: 14 };
  const nodePositions = React.useMemo(() => {
    const n = visibleChildren.length;
    if (n === 0) return [];
    if (n === 1) return [{ x: 50, y: 66 }];
    return visibleChildren.map((_, idx) => {
      const start = 200;
      const end = -20;
      const angle = start + ((end - start) * idx) / (n - 1);
      const rad = (angle * Math.PI) / 180;
      return {
        x: 50 + 39 * Math.cos(rad),
        y: 60 + 27 * Math.sin(rad) + (idx % 2 === 0 ? 1.5 : -1.5),
      };
    });
  }, [visibleChildren]);
  const expandedChild = visibleChildren.find((c) => c.id === expandedId) ?? null;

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
    <Card className="p-5 mb-10 border-border/80 shadow-sm overflow-hidden min-w-0">
      {title && (
        <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-1">{title}</h3>
      )}
      <p className="text-xs text-muted-foreground mb-4 max-w-2xl">
        Web view: center node is the profile; surrounding nodes are connected entities. Thicker lines indicate stronger links.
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
        <div className="hidden md:block relative w-full h-[470px] rounded-2xl border border-border/70 bg-muted/20 overflow-hidden">
          <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full">
            <circle cx={50} cy={60} r={34} fill="none" className="stroke-border/40" strokeDasharray="3 4" />
            {visibleChildren.map((child, idx) => {
              const family = inferFamilyFromHint(child.subtitle ?? child.relationLabel);
              const strokeClass = FAMILY_STYLES[family].line;
              const p = nodePositions[idx];
              return (
                <path
                  key={`edge-${child.id}`}
                  d={`M ${rootPoint.x} ${rootPoint.y} Q 50 36 ${p.x} ${p.y}`}
                  className={strokeClass}
                  fill="none"
                  strokeLinecap="round"
                  strokeWidth={getEdgeStrokeWidth(idx)}
                  opacity={expandedId && expandedId !== child.id ? 0.35 : 1}
                />
              );
            })}
          </svg>

          <div className="absolute left-1/2 top-[7%] -translate-x-1/2 text-center">
            <div className="px-5 py-2.5 rounded-full bg-gradient-to-br from-slate-800 to-slate-900 text-white text-sm font-semibold shadow-md ring-2 ring-slate-700/30">
              {root.name}
            </div>
            {root.subtitle && (
              <div className="mt-1.5 text-xs text-muted-foreground max-w-sm">{root.subtitle}</div>
            )}
          </div>

          {visibleChildren.map((child, idx) => {
            const p = nodePositions[idx];
            const isExpanded = expandedId === child.id;
            return (
              <button
                key={child.id}
                type="button"
                onClick={() => {
                  if (!isExpanded) void loadSecondHop(child);
                  setExpandedId(isExpanded ? null : child.id);
                }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 text-center rounded-xl border bg-card/95 shadow-sm px-2.5 py-2 transition ${
                  isExpanded ? "border-primary shadow-md ring-2 ring-primary/20" : "border-border/70 hover:border-primary/40"
                }`}
                style={{ left: `${p.x}%`, top: `${p.y}%`, width: visibleChildren.length >= 6 ? "150px" : "165px" }}
                title="Click to inspect this connection"
              >
                <div className="text-xs font-semibold text-foreground line-clamp-2 leading-tight">{child.name}</div>
                <div className="text-[11px] text-muted-foreground mt-0.5 line-clamp-1">{child.subtitle ?? child.relationLabel ?? "Link"}</div>
                {child.amountLabel && (
                  <div className="mt-1 text-[11px] font-semibold tabular-nums text-teal-700 dark:text-teal-400 line-clamp-1">
                    {child.amountLabel}
                  </div>
                )}
                {child.evidenceBand && (
                  <div className="mt-1 inline-flex">
                    <Badge
                      variant={child.evidenceBand === "High" ? "success" : child.evidenceBand === "Medium" ? "warning" : "neutral"}
                    >
                      {child.evidenceBand}
                    </Badge>
                  </div>
                )}
              </button>
            );
          })}
        </div>

        <div className="md:hidden w-full grid grid-cols-1 sm:grid-cols-2 gap-2">
          {visibleChildren.map((child, idx) => {
            const isExpanded = expandedId === child.id;
            return (
              <button
                key={child.id}
                type="button"
                onClick={() => {
                  if (!isExpanded) void loadSecondHop(child);
                  setExpandedId(isExpanded ? null : child.id);
                }}
                className="text-left rounded-xl border border-border bg-card px-3 py-2"
              >
                <div className="flex items-center gap-2">
                  <span className={`${getEdgeWidthClass(idx)} h-5 rounded-full bg-primary/70`} />
                  <span className="text-sm font-semibold text-foreground">{child.name}</span>
                </div>
                <div className="mt-1 text-xs text-muted-foreground">{child.subtitle ?? child.relationLabel ?? "Link"}</div>
              </button>
            );
          })}
        </div>

        {expandedChild && (
          <div className="mt-4 w-full rounded-xl border border-border/70 bg-card p-4 text-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-semibold text-foreground">{expandedChild.name}</div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  {expandedChild.scope === "westminster"
                    ? "Westminster"
                    : expandedChild.scope === "local"
                      ? "Local council"
                      : "Companies House"}
                  {expandedChild.relationLabel ? ` · ${expandedChild.relationLabel}` : ""}
                </div>
              </div>
              {expandedChild.href && (
                <a href={expandedChild.href} className="text-xs font-medium text-primary hover:underline">
                  Open profile
                </a>
              )}
            </div>
            {expandedChild.amountLabel && (
              <div className="mt-2 text-sm font-semibold tabular-nums text-teal-700 dark:text-teal-400">{expandedChild.amountLabel}</div>
            )}
            {expandedChild.volatilityLabel && (
              <div className="mt-1 text-xs text-muted-foreground">
                {expandedChild.volatilityLabel === "Recurring" ? "Recurring over time" : "Single instance"}
              </div>
            )}
            <div className="mt-3 pt-3 border-t border-border/60">
              <div className="text-xs font-medium text-foreground mb-1.5">Second hop</div>
              {secondHopLoading[expandedChild.id] && <div className="text-xs text-muted-foreground">Loading linked entities...</div>}
              {!secondHopLoading[expandedChild.id] && secondHopError[expandedChild.id] && (
                <div className="text-xs text-amber-700 dark:text-amber-400">{secondHopError[expandedChild.id]}</div>
              )}
              {!secondHopLoading[expandedChild.id] && !secondHopError[expandedChild.id] && (secondHopById[expandedChild.id]?.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {secondHopById[expandedChild.id].map((item) => (
                    <a
                      key={`${item.entityType}-${item.id}`}
                      href={getEntityRouteFromParts(item.entityType, item.slug)}
                      className="inline-flex items-center rounded-full border border-border bg-background px-2 py-0.5 text-xs text-foreground hover:border-primary/40 hover:text-primary"
                    >
                      {item.name}
                    </a>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-muted-foreground">No linked entities found.</div>
              ))}
            </div>
          </div>
        )}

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
