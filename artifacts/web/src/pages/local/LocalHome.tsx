import React from "react";
import { Link } from "wouter";
import { Container, Card, PageIntro } from "@/components/shared";
import { MapPin, Building2, ArrowRight, Globe, FileText } from "lucide-react";

export default function LocalHome() {
  return (
    <Container className="py-12 pb-24">
      <PageIntro
        title="Local government & planning"
        description="Explore councils, councillors, committees, and planning applications. This section connects local democracy and development to the same evidence-backed data we use for Westminster—so you can trace influence from national to neighbourhood."
      />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mb-12">
        <Link href="/local/who-represents-me">
          <Card className="p-6 h-full transition-all hover:shadow-lg hover:border-primary/30 cursor-pointer group border-2">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <MapPin className="h-6 w-6" />
              </div>
              <div className="min-w-0">
                <h2 className="text-xl font-bold font-serif text-foreground group-hover:text-primary transition-colors">
                  Who represents me?
                </h2>
                <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                  Enter your postcode or select your council to find your local councillors and committees.
                </p>
                <span className="inline-flex items-center gap-1 mt-3 text-sm font-semibold text-primary">
                  Find councillors <ArrowRight className="h-4 w-4" />
                </span>
              </div>
            </div>
          </Card>
        </Link>

        <Link href="/local/councils">
          <Card className="p-6 h-full transition-all hover:shadow-lg hover:border-primary/30 cursor-pointer group border-2">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <Building2 className="h-6 w-6" />
              </div>
              <div className="min-w-0">
                <h2 className="text-xl font-bold font-serif text-foreground group-hover:text-primary transition-colors">
                  Browse councils
                </h2>
                <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                  See all councils in the database. Open a council to view wards, current members, committees, and
                  planning applications.
                </p>
                <span className="inline-flex items-center gap-1 mt-3 text-sm font-semibold text-primary">
                  View directory <ArrowRight className="h-4 w-4" />
                </span>
              </div>
            </div>
          </Card>
        </Link>

        <Link href="/local/planning">
          <Card className="p-6 h-full transition-all hover:shadow-lg hover:border-primary/30 cursor-pointer group border-2">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <FileText className="h-6 w-6" />
              </div>
              <div className="min-w-0">
                <h2 className="text-xl font-bold font-serif text-foreground group-hover:text-primary transition-colors">
                  Planning applications
                </h2>
                <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                  Browse planning applications across all councils. Filter by council or status.
                </p>
                <span className="inline-flex items-center gap-1 mt-3 text-sm font-semibold text-primary">
                  View all <ArrowRight className="h-4 w-4" />
                </span>
              </div>
            </div>
          </Card>
        </Link>

        <Card className="p-6 border-2 border-dashed border-border bg-muted/30">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
              <MapPin className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl font-bold font-serif text-foreground">One connected graph</h2>
              <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                Councillors and MPs can be the same person. When we’ve linked them, you’ll see national and local roles
                on the same profile—so influence from Westminster to your council is visible in one place.
              </p>
              <Link href="/" className="inline-flex items-center gap-1.5 mt-4 text-sm font-medium text-primary hover:underline">
                <Globe className="h-4 w-4" /> Explore national data
              </Link>
            </div>
          </div>
        </Card>
      </div>

      <Card className="p-6 bg-primary/5 border-primary/20">
        <p className="text-sm text-foreground/90 leading-relaxed">
          <strong>Data source:</strong> Council and planning data here is from our seed and manual imports. We don’t
          yet scrape live from every council. If your council is missing, it’s a coverage gap—not a statement about that
          council.
        </p>
      </Card>
    </Container>
  );
}
