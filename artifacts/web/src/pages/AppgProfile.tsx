import * as React from "react";
import { useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Container, ProfileHeader, Card, Badge, EmptyState } from "@/components/shared";
import { Loader2, AlertCircle } from "lucide-react";
import { Link } from "wouter";
import { formatMoney } from "@/lib/format";
import { getOrganisationRoute } from "@/lib/routes";
import ExplainDataPanel from "@/components/ExplainDataPanel";

type AppgProfileResponse = {
  id: number;
  name: string;
  slug: string;
  purpose: string | null;
  category: string | null;
};

type AssociatedOrgsResponse = {
  appgId: number;
  appgName: string;
  organisations: Array<{
    organisationId: number;
    organisationName: string;
    organisationSlug: string;
    donationCount: number;
    interestCount: number;
    totalAmount: string;
    relationLabel: string;
    evidenceBand: "High" | "Medium" | "Low";
  }>;
};

async function fetchAppg(slug: string): Promise<AppgProfileResponse | null> {
  const res = await fetch(`/api/appgs/${encodeURIComponent(slug)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
  return res.json();
}

async function fetchAssociatedOrganisations(slug: string): Promise<AssociatedOrgsResponse | null> {
  const res = await fetch(`/api/appgs/${encodeURIComponent(slug)}/associated-organisations`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
  return res.json();
}

export default function AppgProfile() {
  const params = useParams();
  const slug = params.slug || "";

  const { data: appg, isLoading: appgLoading, isError: appgError } = useQuery({
    queryKey: ["appg", slug],
    enabled: slug.length > 0,
    queryFn: () => fetchAppg(slug),
    staleTime: 5 * 60 * 1000,
  });

  const { data: associated, isLoading: assocLoading } = useQuery({
    queryKey: ["appg-associated-organisations", slug],
    enabled: slug.length > 0,
    queryFn: () => fetchAssociatedOrganisations(slug),
    staleTime: 5 * 60 * 1000,
  });

  const loading = appgLoading || assocLoading;
  if (loading) {
    return (
      <Container className="py-20 flex flex-col items-center justify-center text-muted-foreground">
        <Loader2 className="w-10 h-10 animate-spin mb-4 text-primary" />
        <p>Loading APPG...</p>
      </Container>
    );
  }

  if (appgError || !appg) {
    return (
      <Container className="py-20">
        <EmptyState
          icon={AlertCircle}
          title="APPG not found"
          description={`No APPG found for "${slug}". Check the URL or search from the homepage.`}
        />
      </Container>
    );
  }

  const subtitle = [appg.category ? `Category: ${appg.category}` : null, appg.purpose ? `Purpose: ${appg.purpose}` : null]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <ProfileHeader
        title={appg.name}
        subtitle={subtitle || null}
        stats={[
          {
            label: "Associated orgs (top)",
            value: associated?.organisations?.length ? associated.organisations.length : 0,
          },
        ]}
      />

      <Container className="pb-24">
        <Card className="p-5 mb-10">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-sm font-semibold text-foreground">Associated organisations</div>
              <div className="mt-1 text-xs text-muted-foreground">
                Organisations connected to people listed as APPG officers/support (derived via donations and declared interests).
              </div>
            </div>
            <Badge variant="neutral">v1</Badge>
          </div>

          {!associated?.organisations?.length ? (
            <div className="mt-4 text-sm text-muted-foreground">No associated organisations found yet.</div>
          ) : (
            <ul className="mt-4 space-y-3">
              {associated.organisations.slice(0, 10).map((o) => (
                <li key={o.organisationId} className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <Link
                      href={getOrganisationRoute(o.organisationSlug)}
                      className="text-sm font-medium text-primary hover:underline"
                    >
                      {o.organisationName}
                    </Link>
                    <div className="mt-1 text-xs text-muted-foreground">
                      <div>{o.relationLabel}</div>
                      <div>
                        {o.donationCount ? `${o.donationCount} donation${o.donationCount === 1 ? "" : "s"}` : "0 donations"}
                        {" · "}
                        {o.interestCount ? `${o.interestCount} interest${o.interestCount === 1 ? "" : "s"}` : "0 interests"}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-semibold text-emerald-700">{formatMoney(o.totalAmount)}</div>
                    <Badge
                      variant={o.evidenceBand === "High" ? "success" : o.evidenceBand === "Medium" ? "warning" : "neutral"}
                      className="mt-2"
                      title="Evidence density label for this association."
                    >
                      Evidence: {o.evidenceBand}
                    </Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <ExplainDataPanel
          sources={[]}
          note="This influence surface is descriptive: it links organisations to an APPG via officers/support people, then summarises donations and declared interests connected to those people."
        />
      </Container>
    </>
  );
}

