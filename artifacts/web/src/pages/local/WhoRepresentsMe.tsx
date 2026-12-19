import * as React from "react";
import { Link } from "wouter";
import { Container, Card, PageIntro, EmptyState } from "@/components/shared";
import { Loader2, MapPin, Users, ChevronRight } from "lucide-react";
import { PostcodeLookup } from "@/components/PostcodeLookup";
import { getPersonRoute, getCouncilRoute } from "@/lib/routes";
import { useQuery } from "@tanstack/react-query";
import { ProfileSummary } from "@/components/ProfileSummary";
import { SecondJobsCard, type SecondJobsPerson } from "@/pages/SecondJobs";
import { SwimLegend, SwimlaneTimeline, type SwimKind, type SwimSpan } from "@/components/SwimlaneTimeline";

type CouncilSummary = {
  id: number;
  slug: string;
  name: string;
  country: string;
  tier: string | null;
};

type CouncilDetail = {
  council: { id: number; slug: string; name: string; country: string; tier: string | null };
  wards: Array<{ id: number; slug: string; name: string }>;
  members: Array<{
    personId: number;
    slug: string;
    name: string;
    party: string | null;
    role: string;
    wardSlug: string | null;
    wardName: string | null;
  }>;
  committees: Array<{ id: number; slug: string; name: string }>;
};

/** Everything we hold for the MP found from the postcode: In short, timeline, second jobs, trail. */
function YourMp({ slug }: { slug: string }) {
  const trail = useQuery({
    queryKey: ["trail", "person", slug],
    queryFn: async () => {
      const r = await fetch(`/api/trail/person/${encodeURIComponent(slug)}`);
      if (!r.ok) throw new Error("Could not load");
      return (await r.json()).data as {
        focus: { name: string };
        lanes: { key: string; ref: { name: string } }[];
        events: { recordId: number; date: string | null; kind: SwimKind; lane: string; title: string; amount: number | null; inferred: boolean }[];
        spans?: SwimSpan[];
      };
    },
    staleTime: 5 * 60_000,
  });
  const jobs = useQuery({
    queryKey: ["second-jobs", slug],
    queryFn: async () => {
      const r = await fetch(`/api/second-jobs?person=${encodeURIComponent(slug)}`);
      if (!r.ok) throw new Error("Could not load");
      return (await r.json()).data as SecondJobsPerson[];
    },
    staleTime: 5 * 60_000,
  });
  const t = trail.data;
  // All of their own records on one row (the full trail page splits them by organisation).
  const own = t ? t.events.filter((e) => !(e as { context?: boolean }).context).map((e) => ({ ...e, lane: t.lanes[0].key })) : [];
  return (
    <section aria-label="Your MP: everything we hold" className="mb-10 space-y-6">
      <ProfileSummary type="person" slug={slug} bare />
      {t && (own.length > 0 || (t.spans?.length ?? 0) > 0) && (
        <div className="border border-[#b1b4b6] bg-white p-4">
          <h2 className="mb-2 text-xl font-bold">Timeline of {t.focus.name}'s records</h2>
          <div className="mb-3">
            <SwimLegend kinds={[...new Set(own.map((e) => e.kind))]} />
          </div>
          <SwimlaneTimeline caption={`Records naming ${t.focus.name}`} lanes={[{ key: t.lanes[0].key, label: t.focus.name }]} events={own} spans={t.spans?.map((sp) => ({ ...sp, lane: t.lanes[0].key }))} />
          <p className="mt-3 text-sm">
            <Link href={`/trail/person/${slug}`} className="link font-bold">
              See the full money trail, with the organisations in their records
            </Link>
          </p>
        </div>
      )}
      {jobs.data && jobs.data.length > 0 && (
        <div>
          <h2 className="mb-2 text-xl font-bold">Second jobs they declared</h2>
          <SecondJobsCard p={jobs.data[0]} headingLevel={3} />
        </div>
      )}
    </section>
  );
}

export default function WhoRepresentsMe() {
  const [councils, setCouncils] = React.useState<CouncilSummary[]>([]);
  const [mpSlugs, setMpSlugs] = React.useState<string[]>([]);
  const [selectedCouncil, setSelectedCouncil] = React.useState<CouncilDetail | null>(null);
  const [loadingCouncils, setLoadingCouncils] = React.useState(true);
  const [loadingCouncil, setLoadingCouncil] = React.useState(false);
  const [councilSearch, setCouncilSearch] = React.useState("");

  React.useEffect(() => {
    let cancelled = false;
    setLoadingCouncils(true);
    const params = councilSearch ? `?q=${encodeURIComponent(councilSearch)}` : "?limit=50";
    fetch(`/api/local/councils${params}`)
      .then((res) => {
        if (!res.ok) throw new Error(res.statusText);
        return res.json();
      })
      .then((d: { councils: CouncilSummary[] }) => {
        if (!cancelled) setCouncils(d.councils ?? []);
      })
      .catch(() => {
        if (!cancelled) setCouncils([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingCouncils(false);
      });
    return () => {
      cancelled = true;
    };
  }, [councilSearch]);

  const handleSelectCouncil = (slug: string) => {
    setLoadingCouncil(true);
    setSelectedCouncil(null);
    fetch(`/api/local/councils/${encodeURIComponent(slug)}`)
      .then((res) => {
        if (!res.ok) throw new Error(res.statusText);
        return res.json();
      })
      .then((d: CouncilDetail) => {
        setSelectedCouncil(d);
      })
      .catch(() => {
        setSelectedCouncil(null);
      })
      .finally(() => {
        setLoadingCouncil(false);
      });
  };

  return (
    <Container className="py-12 pb-24 min-w-0">
      <PageIntro
        title="Who represents me?"
        description="Find your MP from your postcode, then find your local councillors by choosing your council below."
      />

      <Card className="p-6 mb-10">
        <h2 className="text-lg font-semibold mb-2 flex items-center gap-2">
          <MapPin className="w-5 h-5 text-primary" />
          Find your MP
        </h2>
        <PostcodeLookup headingLevel={3} onFound={setMpSlugs} />
      </Card>

      {mpSlugs.map((slug) => (
        <YourMp key={slug} slug={slug} />
      ))}

      <div className="mb-6">
        <h2 className="text-lg font-semibold mb-2">Or select your council</h2>
        <input
          type="text"
          value={councilSearch}
          onChange={(e) => setCouncilSearch(e.target.value)}
          placeholder="Search councils by name…"
          className="w-full max-w-md rounded-lg border border-border px-3 py-2 text-sm"
        />
      </div>

      {loadingCouncils ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      ) : councils.length === 0 ? (
        councilSearch.trim() ? (
          <EmptyState icon={MapPin} title="No councils match that name" description="Check the spelling, or try part of the name, for example “Leeds”." />
        ) : (
          <EmptyState
            icon={MapPin}
            title="Council data is not loaded yet"
            description="The list of councils has not been imported. Your MP's details above are not affected."
          />
        )
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-10">
          {councils.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => handleSelectCouncil(c.slug)}
              className="text-left p-4 rounded-xl border border-border hover:border-primary/40 hover:bg-primary/5 transition-all flex items-center justify-between gap-4"
            >
              <div>
                <div className="font-semibold text-foreground">{c.name}</div>
                <div className="text-sm text-muted-foreground mt-0.5">
                  {c.country}
                  {c.tier ? ` · ${c.tier}` : ""}
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-muted-foreground shrink-0" />
            </button>
          ))}
        </div>
      )}

      {loadingCouncil && (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      )}

      {selectedCouncil && !loadingCouncil && (
        <Card className="p-6 border-primary/30">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-xl font-bold">
              {selectedCouncil.council.name}
            </h2>
            <Link
              href={getCouncilRoute(selectedCouncil.council.slug)}
              className="text-sm font-medium text-primary hover:underline"
            >
              Full council profile →
            </Link>
          </div>

          {selectedCouncil.members.length === 0 ? (
            <p className="text-muted-foreground">No current members on file.</p>
          ) : (
            <>
              <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3 flex items-center gap-2">
                <Users className="w-4 h-4" />
                Current councillors
              </h3>
              <ul className="space-y-3">
                {selectedCouncil.members.map((m) => (
                  <li key={m.personId}>
                    <Link
                      href={getPersonRoute(m.slug)}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border/50 hover:border-primary/30 hover:bg-primary/5 transition-colors group"
                    >
                      <div>
                        <span className="font-semibold text-foreground group-hover:text-primary">
                          {m.name}
                        </span>
                        <div className="text-sm text-muted-foreground mt-0.5">
                          {m.role}
                          {m.wardName ? ` · ${m.wardName}` : ""}
                          {m.party ? ` · ${m.party}` : ""}
                        </div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-muted-foreground shrink-0" />
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}

          {selectedCouncil.committees.length > 0 && (
            <div className="mt-6 pt-6 border-t border-border">
              <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                Committees
              </h3>
              <ul className="flex flex-wrap gap-2">
                {selectedCouncil.committees.map((c) => (
                  <li key={c.id}>
                    <span className="px-3 py-1 rounded-full bg-muted text-sm">
                      {c.name}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}
    </Container>
  );
}
