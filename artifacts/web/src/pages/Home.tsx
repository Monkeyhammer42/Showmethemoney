import React from "react";
import { Link, useLocation } from "wouter";
import { Search, Shield, Database, Link as LinkIcon, ArrowRight, Newspaper, Network, MapPin, Compass, TrendingUp } from "lucide-react";
import { Container, Card, Badge } from "@/components/shared";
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
      <section className="relative overflow-hidden bg-slate-900 text-white py-24 lg:py-32">
        <div className="absolute inset-0 z-0 opacity-20">
          <img 
            src={`${import.meta.env.BASE_URL}images/hero-bg.png`} 
            alt="Institutional background" 
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-900 via-slate-900/60 to-transparent" />
        </div>
        
        <Container className="relative z-10 flex flex-col items-center text-center">
          <Badge className="mb-6 bg-white/10 text-white border-white/20 hover:bg-white/20 transition-colors">
            {SITE_NAME}
          </Badge>
          <h1 className="text-4xl md:text-6xl lg:text-7xl font-serif font-bold tracking-tight max-w-4xl leading-tight text-white">
            Public records on <span className="text-emerald-400">UK politics</span>, in one place.
          </h1>
          <p className="mt-6 text-lg md:text-xl text-slate-300 max-w-2xl leading-relaxed">
            See donations, declared interests, roles and sponsored travel as published in official registers. Every item links to its original source.
          </p>
          
          <div className="w-full max-w-2xl mt-10">
            <form onSubmit={handleSearch} className="relative flex items-center">
              <Search className="absolute left-4 w-6 h-6 text-slate-400" />
              <input 
                name="q"
                type="text" 
                placeholder="Search by name, constituency, or organisation..." 
                className="w-full pl-14 pr-32 py-4 md:py-5 rounded-2xl bg-white text-slate-900 text-lg border-2 border-transparent focus:outline-none focus:border-primary focus:ring-4 focus:ring-primary/20 transition-all shadow-xl"
              />
              <button 
                type="submit"
                className="absolute right-2 top-2 bottom-2 px-6 bg-primary hover:opacity-90 text-primary-foreground rounded-xl font-medium transition-opacity"
              >
                Search
              </button>
            </form>
          </div>
        </Container>
      </section>

      <section className="py-16 bg-white border-b border-slate-100">
        <Container>
          <div className="mb-10">
            <h2 className="text-2xl font-serif font-bold text-slate-900 flex items-center gap-2">
              <Compass className="w-6 h-6 text-primary" />
              Start here
            </h2>
            <p className="mt-2 text-slate-600">
              Three ways to explore the data.
            </p>
          </div>
          <div className="grid md:grid-cols-3 gap-6">
            <Link href="/search">
              <Card className="p-6 hover:border-primary/30 transition-colors cursor-pointer group h-full">
                <h4 className="font-bold text-slate-900 group-hover:text-primary transition-colors">Find your MP</h4>
                <p className="text-sm text-slate-500 mt-1">Search by name or constituency. View their donations, interests, and financial links in one place.</p>
              </Card>
            </Link>
            <Link href="/journalist?recordType=donation">
              <Card className="p-6 hover:border-primary/30 transition-colors cursor-pointer group h-full">
                <h4 className="font-bold text-slate-900 group-hover:text-primary transition-colors">Browse donations</h4>
                <p className="text-sm text-slate-500 mt-1">Filter by amount, sector, party, and date. Share your filter with a copyable link.</p>
              </Card>
            </Link>
            <Link href="/graph-explorer">
              <Card className="p-6 hover:border-primary/30 transition-colors cursor-pointer group h-full">
                <h4 className="font-bold text-slate-900 group-hover:text-primary transition-colors">Explore links</h4>
                <p className="text-sm text-slate-500 mt-1">See which people and organisations are linked through published donations and interests. Filter by date for historical views.</p>
              </Card>
            </Link>
          </div>
        </Container>
      </section>

      {trending && trending.length > 0 && (
        <section className="py-16 bg-slate-50">
          <Container>
            <div className="mb-8">
              <h2 className="text-2xl font-serif font-bold text-slate-900 flex items-center gap-2">
                <TrendingUp className="w-6 h-6 text-emerald-600" />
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
            <h2 className="text-3xl font-serif font-bold text-slate-900">How the Tracker Works</h2>
            <p className="mt-4 text-slate-600 max-w-2xl mx-auto">
              Source documents become structured records. Records become a graph of connections. Every claim traces back to evidence.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-8">
            <Card className="p-8 border-none shadow-md bg-slate-50">
              <div className="w-12 h-12 bg-primary/10 text-primary rounded-xl flex items-center justify-center mb-6">
                <Database className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-bold mb-3 text-slate-900">1. Raw Source Layer</h3>
              <p className="text-slate-600 leading-relaxed">
                We begin by ingesting original source documents, such as the Register of Members' Financial Interests or Electoral Commission data.
              </p>
            </Card>

            <Card className="p-8 border-none shadow-md bg-slate-50">
              <div className="w-12 h-12 bg-emerald-100 text-emerald-700 rounded-xl flex items-center justify-center mb-6">
                <Shield className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-bold mb-3 text-slate-900">2. Canonical Records</h3>
              <p className="text-slate-600 leading-relaxed">
                Raw data is parsed into structured, canonical records (like a specific donation or registered interest). Every record links back to its exact source.
              </p>
            </Card>

            <Card className="p-8 border-none shadow-md bg-slate-50">
              <div className="w-12 h-12 bg-purple-100 text-purple-700 rounded-xl flex items-center justify-center mb-6">
                <LinkIcon className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-bold mb-3 text-slate-900">3. Derived Relationships</h3>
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
                  <h4 className="font-bold text-slate-900 group-hover:text-primary transition-colors">Donations</h4>
                  <p className="text-sm text-slate-500 mt-1">Financial contributions</p>
                </Card>
              </Link>
              <Link href="/records?recordType=travel">
                <Card className="p-6 hover:border-primary/30 transition-colors cursor-pointer group">
                  <div className="text-3xl mb-2">✈️</div>
                  <h4 className="font-bold text-slate-900 group-hover:text-primary transition-colors">Travel</h4>
                  <p className="text-sm text-slate-500 mt-1">Sponsored trips</p>
                </Card>
              </Link>
              <Link href="/records?recordType=interest">
                <Card className="p-6 hover:border-primary/30 transition-colors cursor-pointer group">
                  <div className="text-3xl mb-2">🏢</div>
                  <h4 className="font-bold text-slate-900 group-hover:text-primary transition-colors">Interests</h4>
                  <p className="text-sm text-slate-500 mt-1">Declared directorships</p>
                </Card>
              </Link>
              <Link href="/records?recordType=appg_officer">
                <Card className="p-6 hover:border-primary/30 transition-colors cursor-pointer group">
                  <div className="text-3xl mb-2">🏛️</div>
                  <h4 className="font-bold text-slate-900 group-hover:text-primary transition-colors">APPGs</h4>
                  <p className="text-sm text-slate-500 mt-1">Parliamentary groups</p>
                </Card>
              </Link>
              <Link href="/journalist">
                <Card className="p-6 hover:border-purple-200 transition-colors cursor-pointer group col-span-2 md:col-span-2">
                  <div className="flex items-center gap-3 mb-2">
                    <Newspaper className="w-5 h-5 text-purple-600" />
                    <h4 className="font-bold text-slate-900 group-hover:text-purple-700 transition-colors">
                      Journalist / research mode
                    </h4>
                  </div>
                  <p className="text-sm text-slate-500">
                    Filters for amount, sector, party, and date. Share your view with a copyable link. Built for research.
                  </p>
                </Card>
              </Link>

              <Link href="/graph-explorer">
                <Card className="p-6 hover:border-primary/30 transition-colors cursor-pointer group col-span-2 md:col-span-2">
                  <div className="flex items-center gap-3 mb-2">
                    <Network className="w-5 h-5 text-primary" />
                    <h4 className="font-bold text-slate-900 group-hover:text-primary transition-colors">
                      Graph Explorer
                    </h4>
                  </div>
                  <p className="text-sm text-slate-500">
                    Find multi-step evidence-backed paths. Filter by date range for historical snapshots. Export graph as JSON.
                  </p>
                </Card>
              </Link>

              <Link href="/local">
                <Card className="p-6 hover:border-emerald-200 transition-colors cursor-pointer group col-span-2 md:col-span-2">
                  <div className="flex items-center gap-3 mb-2">
                    <MapPin className="w-5 h-5 text-emerald-600" />
                    <h4 className="font-bold text-slate-900 group-hover:text-emerald-700 transition-colors">
                      Local councils & planning
                    </h4>
                  </div>
                  <p className="text-sm text-slate-500">
                    Councils, councillors, committees, and planning applications—all linked to the same people and organisations.
                  </p>
                </Card>
              </Link>
            </div>
          </div>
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
