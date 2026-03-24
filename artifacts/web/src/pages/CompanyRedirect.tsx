import { useEffect } from "react";
import { useLocation, useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Loader2, AlertCircle } from "lucide-react";
import { Container, EmptyState } from "@/components/shared";
import { getOrganisationRoute } from "@/lib/routes";

export default function CompanyRedirect() {
  const params = useParams();
  const companyNumber = params.companyNumber ?? "";
  const [, setLocation] = useLocation();

  const { data, isLoading, isError } = useQuery({
    queryKey: ["company-lookup", companyNumber],
    queryFn: async () => {
      const res = await fetch(
        `/api/organisations/lookup/by-company-number/${encodeURIComponent(companyNumber)}`,
      );
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return res.json() as Promise<{ slug: string }>;
    },
    enabled: companyNumber.length > 0,
  });

  useEffect(() => {
    if (data?.slug) {
      setLocation(getOrganisationRoute(data.slug));
    }
  }, [data, setLocation]);

  if (!companyNumber) {
    return (
      <Container className="py-20">
        <EmptyState title="Missing company number" description="Use /company/ followed by a UK company number." />
      </Container>
    );
  }

  if (isLoading) {
    return (
      <Container className="py-20 flex flex-col items-center justify-center text-muted-foreground">
        <Loader2 className="w-10 h-10 animate-spin mb-4 text-primary" />
        <p>Looking up organisation…</p>
      </Container>
    );
  }

  if (isError) {
    return (
      <Container className="py-20">
        <EmptyState
          icon={AlertCircle}
          title="Lookup failed"
          description="Could not look up that company number. Try again later."
        />
      </Container>
    );
  }

  if (data === null) {
    return (
      <Container className="py-20">
        <EmptyState
          title="No organisation linked"
          description={`We don’t have an organisation linked to company number ${companyNumber}. Try search or open an organisation by name.`}
        />
      </Container>
    );
  }

  return (
    <Container className="py-20 flex flex-col items-center justify-center text-muted-foreground">
      <Loader2 className="w-10 h-10 animate-spin mb-4 text-primary" />
      <p>Redirecting…</p>
    </Container>
  );
}
