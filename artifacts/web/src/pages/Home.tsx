import React from "react";
import { Link, useLocation } from "wouter";
import { Search, Shield, Database, Link as LinkIcon, ArrowRight, Newspaper, Network, MapPin, Compass, TrendingUp } from "lucide-react";
import { Container, Card, Badge, Window } from "@/components/shared";
import { PostcodeLookup } from "@/components/PostcodeLookup";
import { formatMoney } from "@/lib/format";
import { getRecordRoute } from "@/lib/routes";
import { SITE_NAME } from "@/lib/site";

export default function Home() {
  const [, setLocation] = useLocation();
  const [trending, setTrending] = React.useState<Array<{
    recordId: number;
    title: string;
    amount: string;
    date: string | null;
    personName: string | null;
    personSlug: string | null;
    organisationName: string | null;
    organisationSlug: string | null;
    sourceName: string;
  }> | null>(null);

  React.useEffect(() => {
    fetch("/api/trending/donations?days=365&limit=6")
      .then((r) => r.ok ? r.json() : null)
      .then((d) => d?.donations ? setTrending(d.donations) : setTrending([]))
      .catch(() => setTrending([]));
  }, []);

  const handleSearch = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const query = formData.get("q") as string;
    if (query.trim()) {
      setLocation(`/search?q=${encodeURIComponent(query.trim())}`);
    }
  };

  return (
    <div className="flex flex-col w-full min-w-0">
      {/* Hero: blue "desktop sky" band with a search window */}
      <section className="bg-gradient-to-b from-[#1d5fc8] via-[#1d70b8] to-[#3a8ad6] text-white border-b-4 border-[#0a3f9e]">
        <Container className="py-12 md:py-16 grid lg:grid-cols-[1.1fr_1fr] gap-10 items-center">
          <div>
            <h1 className="text-3xl sm:text-4xl md:text-5xl font-bold leading-tight text-white">
              Public records on UK politics, in one place.
            </h1>
            <p className="mt-5 text-lg md:text-xl text-white max-w-xl leading-relaxed">
              See donations, declared interests, roles and sponsored travel as published in official registers. Every item links to its original source.
            </p>
          </div>

          <div className="win text-[#0b0c0c]">
            <div className="win-titlebar">
              <Search className="w-4 h-4" aria-hidden="true" />
              <span>Search public records</span>
            </div>
            <div className="win-body bg-[#f7f6f0]">
              <form onSubmit={handleSearch} role="search" aria-label="Search the records">
                <label htmlFor="home-search" className="block font-bold mb-1">
                  Name, constituency or organisation
                </label>
                <p id="home-search-hint" className="text-sm text-[#505a5f] mb-2">For example, an MP’s name or a company.</p>
                <div className="flex gap-2">
                  <input
                    id="home-search"
                    name="q"
                    type="search"
                    aria-describedby="home-search-hint"
                    className="flex-1 min-w-0 px-3 py-2.5 text-lg bg-white border-2 border-[#0b0c0c] rounded-[2px]"
                  />
                  <button type="submit" className="btn-primary text-lg">
                    Search
                  </button>
                </div>
              </form>
            </div>
          </div>
        </Container>
      </section>

      <section className="py-12 bg-white border-b border-[#b1b4b6]">
        <Container>
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <Compass className="w-6 h-6 text-[#1d70b8]" aria-hidden="true" />
            Start here
          </h2>
          <p className="mt-2 mb-6 text-[#3f474b]">Three ways to explore the data.</p>
          <ul className="grid md:grid-cols-3 gap-6">
            {[
              { href: "/search", title: "Search by name", body: "Search for an MP, peer or organisation by name. See their roles, donations, interests and travel in one place." },
              { href: "/journalist?recordType=donation", title: "Browse donations", body: "Filter by amount, party and date. Share your filter with a copyable link." },
              { href: "/connections", title: "Connections", body: "Follow published records from one name to the next, or ask how two names are connected. Every step links to its source." },
            ].map((c) => (
              <li key={c.href}>
                <Link href={c.href} className="group block h-full no-underline text-[#0b0c0c]">
                  <Card className="p-5 h-full group-hover:border-[#0a3f9e] group-hover:shadow-md transition-shadow">
                    <h3 className="font-bold text-lg text-[#1d70b8] underline underline-offset-2 group-hover:decoration-[3px]">{c.title}</h3>
                    <p className="text-[#3f474b] mt-2">{c.body}</p>
                  </Card>
                </Link>
              </li>
            ))}
          </ul>
        </Container>
      </section>

      <section className="py-12 bg-[#f3f2f1] border-b border-[#b1b4b6]">
        <Container>
          <div className="grid md:grid-cols-2 gap-6 items-start">
            <Window id="home-postcode" title="Find your MP by postcode" icon={<MapPin className="w-4 h-4" />}>
              <PostcodeLookup headingLevel={3} />
            </Window>
            <Window id="home-new" title="What's new" icon={<Newspaper className="w-4 h-4" />}>
              <p>
                Records added to this site in the last week, newest first. Each one links to its original public source.
              </p>
              <p className="mt-3">
                <Link href="/whats-new" className="link font-bold">
                  See what&apos;s new this week
                </Link>
              </p>
            </Window>
          </div>
        </Container>
      </section>

      {trending && trending.length > 0 && (
        <section className="py-16 bg-slate-50">
          <Container>
            <div className="mb-8">
              <h2 className="text-2xl font-serif font-bold text-slate-900 flex items-center gap-2">
                <TrendingUp className="w-6 h-6 text-emerald-600" aria-hidden="true" />
                Recently recorded donations
              </h2>
              <p className="mt-2 text-slate-600 text-sm">
                The most recently dated donations in our data, newest first. Shown as published; no ranking.
              </p>
            </div>
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
              {trending.map((d) => (
                <Link key={d.recordId} href={getRecordRoute(d.recordId)}>
                  <Card className="p-4 hover:border-emerald-200 transition-colors cursor-pointer group">
                    <div className="text-lg font-bold text-emerald-700">{formatMoney(d.amount)}</div>
                    <div className="text-sm text-slate-700 mt-1">{d.title}</div>
                    {(d.organisationName || d.personName) && (
                      <div className="text-xs text-slate-500 mt-2">
                        {d.organisationName && d.personName
                          ? `${d.organisationName} → ${d.personName}`
                          : d.organisationName || d.personName}
                      </div>
                    )}
                  </Card>
                </Link>
              ))}
            </div>
            <div className="mt-6 text-center">
              <Link href="/journalist?recordType=donation" className="text-primary font-medium hover:underline text-sm">
                Browse all donations →
              </Link>
            </div>
          </Container>
        </section>
      )}

      <section className="py-20 bg-white">
        <Container>
          <div className="text-center mb-16">
            <h2 className="text-3xl font-serif font-bold text-slate-900">How this site works</h2>
            <p className="mt-4 text-slate-600 max-w-2xl mx-auto">
              Source documents become structured records. Records show who is linked to what. Every item traces back to its source.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-8">
            <Card className="p-8">
              <div aria-hidden="true" className="w-12 h-12 bg-primary/10 text-primary rounded-xl flex items-center justify-center mb-6">
                <Database className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-bold mb-3 text-slate-900">1. Official sources</h3>
              <p className="text-slate-600 leading-relaxed">
                We begin by ingesting original source documents, such as the Register of Members' Financial Interests or Electoral Commission data.
              </p>
            </Card>

            <Card className="p-8">
              <div aria-hidden="true" className="w-12 h-12 bg-emerald-100 text-emerald-700 rounded-xl flex items-center justify-center mb-6">
                <Shield className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-bold mb-3 text-slate-900">2. One record per item</h3>
              <p className="text-slate-600 leading-relaxed">
                Raw data is parsed into structured, canonical records (like a specific donation or registered interest). Every record links back to its exact source.
              </p>
            </Card>

            <Card className="p-8">
              <div aria-hidden="true" className="w-12 h-12 bg-purple-100 text-purple-700 rounded-xl flex items-center justify-center mb-6">
                <LinkIcon className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-bold mb-3 text-slate-900">3. Links between records</h3>
              <p className="text-slate-600 leading-relaxed">
                We establish connections between entities. We explicitly separate direct, declared links from inferred relationships.
              </p>
            </Card>
          </div>
          
          <div className="mt-12 text-center">
            <Link href="/methodology" className="inline-flex items-center text-primary font-medium hover:opacity-80 hover:underline">
              Read our full methodology <ArrowRight className="w-4 h-4 ml-1" />
            </Link>
          </div>
        </Container>
      </section>

      <section className="py-20 bg-slate-50 border-t border-slate-200">
        <Container>
          <div className="grid md:grid-cols-2 gap-12 items-center">
            <div>
              <h2 className="text-3xl font-serif font-bold text-slate-900 mb-6">Explore the Database</h2>
              <p className="text-slate-600 text-lg mb-8 leading-relaxed">
                Browse donations, interests, travel, and APPG links. Filter by amount, sector, date range, and more.
              </p>
              <Link 
                href="/records" 
                className="inline-flex items-center px-6 py-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-medium transition-colors shadow-lg hover:shadow-xl"
              >
                Browse All Records <ArrowRight className="w-4 h-4 ml-2" />
              </Link>
            </div>
            
            <div className="grid grid-cols-2 gap-4">
              <Link href="/records?recordType=donation">
                <Card className="p-6 hover:border-primary/30 transition-colors cursor-pointer group">
                  <div className="text-3xl mb-2">💰</div>
                  <h3 className="text-base font-bold text-slate-900 group-hover:text-primary transition-colors">Donations</h3>
                  <p className="text-sm text-slate-500 mt-1">Financial contributions</p>
                </Card>
              </Link>
              <Link href="/records?recordType=travel">
                <Card className="p-6 hover:border-primary/30 transition-colors cursor-pointer group">
                  <div className="text-3xl mb-2">✈️</div>
                  <h3 className="text-base font-bold text-slate-900 group-hover:text-primary transition-colors">Travel</h3>
                  <p className="text-sm text-slate-500 mt-1">Sponsored trips</p>
                </Card>
              </Link>
              <Link href="/records?recordType=interest">
                <Card className="p-6 hover:border-primary/30 transition-colors cursor-pointer group">
                  <div className="text-3xl mb-2">🏢</div>
                  <h3 className="text-base font-bold text-slate-900 group-hover:text-primary transition-colors">Interests</h3>
                  <p className="text-sm text-slate-500 mt-1">Declared directorships</p>
                </Card>
              </Link>
              <Link href="/records?recordType=appg_officer">
                <Card className="p-6 hover:border-primary/30 transition-colors cursor-pointer group">
                  <div className="text-3xl mb-2">🏛️</div>
                  <h3 className="text-base font-bold text-slate-900 group-hover:text-primary transition-colors">APPGs</h3>
                  <p className="text-sm text-slate-500 mt-1">Parliamentary groups</p>
                </Card>
              </Link>
              <Link href="/journalist">
                <Card className="p-6 hover:border-purple-200 transition-colors cursor-pointer group col-span-2 md:col-span-2">
                  <div className="flex items-center gap-3 mb-2">
                    <Newspaper className="w-5 h-5 text-purple-600" />
                    <h3 className="text-base font-bold text-slate-900 group-hover:text-purple-700 transition-colors">
                      Journalist / research mode
                    </h3>
                  </div>
                  <p className="text-sm text-slate-500">
                    Filters for amount, sector, party, and date. Share your view with a copyable link. Built for research.
                  </p>
                </Card>
              </Link>

              <Link href="/connections">
                <Card className="p-6 hover:border-primary/30 transition-colors cursor-pointer group col-span-2 md:col-span-2">
                  <div className="flex items-center gap-3 mb-2">
                    <Network className="w-5 h-5 text-primary" />
                    <h3 className="text-base font-bold text-slate-900 group-hover:text-primary transition-colors">
                      Connections
                    </h3>
                  </div>
                  <p className="text-sm text-slate-500">
                    Follow links step by step, see them as a picture, or ask how two names are connected. Every step links to its records.
                  </p>
                </Card>
              </Link>

              <Link href="/local">
                <Card className="p-6 hover:border-emerald-200 transition-colors cursor-pointer group col-span-2 md:col-span-2">
                  <div className="flex items-center gap-3 mb-2">
                    <MapPin className="w-5 h-5 text-emerald-600" />
                    <h3 className="text-base font-bold text-slate-900 group-hover:text-emerald-700 transition-colors">
                      Local councils & planning
                    </h3>
                  </div>
                  <p className="text-sm text-slate-500">
                    The 337 planning authorities in England. Councillors and planning applications are not shown yet: there is no national official list of either.
                  </p>
                </Card>
              </Link>
            </div>
          </div>
        </Container>
      </section>
      
      <section className="py-12 bg-white border-t border-[#b1b4b6]" aria-labelledby="cross-checks-heading">
        <Container>
          <h2 id="cross-checks-heading" className="text-3xl font-serif font-bold text-slate-900">Cross-checks</h2>
          <p className="mt-3 max-w-3xl text-lg text-[#3f474b] leading-relaxed">
            Official registers put side by side: interests registered after the 28-day deadline, donors that also hold
            government contracts, organisations that met a department and hold its contracts, former ministers' new roles,
            and more. Facts and dates only, each linked to the original record.
          </p>
          <Link href="/cross-checks" className="mt-5 inline-flex items-center px-6 py-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-medium">
            See the cross-checks <ArrowRight className="w-4 h-4 ml-2" aria-hidden="true" />
          </Link>
        </Container>
      </section>

      <div className="bg-yellow-50 border-y border-yellow-100 py-4 text-center">
        <Container>
          <p className="text-sm text-yellow-800 flex items-center justify-center gap-2">
            <Shield className="w-4 h-4" />
            Spot an error? <Link href="/corrections" className="font-medium underline hover:text-yellow-900">Report it on our Corrections page</Link>.
          </p>
        </Container>
      </div>
    </div>
  );
}
