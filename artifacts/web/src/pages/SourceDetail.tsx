import React from "react";
import { useParams, Link } from "wouter";
import { useGetSource, getGetSourceQueryKey } from "@workspace/api-client-react";
import { Container, SectionHeading, Card, ReviewStatusBadge, KeyValueList, EmptyState, Badge } from "@/components/shared";
import { formatSourceTypeLabel, formatDate, formatRecordTypeLabel, formatDirectnessLabel, formatMoney } from "@/lib/format";
import { getRecordRoute, getEntityRouteFromParts } from "@/lib/routes";
import { Loader2, ArrowLeft, AlertCircle, ExternalLink, Link as LinkIcon, Database } from "lucide-react";
import ExplainDataPanel from "@/components/ExplainDataPanel";

export default function SourceDetail() {
  const params = useParams();
  const id = parseInt(params.id || "0", 10);
  
  const { data: source, isLoading, isError } = useGetSource(id, {
    query: { queryKey: getGetSourceQueryKey(id), enabled: id > 0 }
  });

  if (isLoading) {
    return (
      <Container className="py-20 flex flex-col items-center justify-center text-muted-foreground">
        <Loader2 className="w-10 h-10 animate-spin mb-4 text-primary" />
        <p>Loading source details...</p>
      </Container>
    );
  }

  if (isError || !source) {
    return (
      <Container className="py-12">
        <EmptyState 
          icon={AlertCircle}
          title="Source not found" 
          description="The requested source document could not be found." 
        />
        <div className="mt-6 text-center">
          <button onClick={() => window.history.back()} className="text-primary font-medium hover:underline inline-flex items-center">
            <ArrowLeft className="w-4 h-4 mr-2" /> Go back
          </button>
        </div>
      </Container>
    );
  }

  const metaItems = [
    { label: "Source Type", value: formatSourceTypeLabel(source.sourceType) },
    { label: "System ID", value: `SRC-${source.id}` },
    { label: "Data Retrieved", value: formatDate(source.retrievedAt) },
  ];

  return (
    <Container className="py-12">
      <div className="mb-6">
        <button onClick={() => window.history.back()} className="text-muted-foreground hover:text-foreground text-sm font-medium transition-colors inline-flex items-center">
          <ArrowLeft className="w-4 h-4 mr-1" /> Back
        </button>
      </div>

      <div className="bg-slate-900 text-white rounded-2xl p-8 md:p-12 mb-8 shadow-lg relative overflow-hidden">
        <div className="absolute right-0 top-0 w-64 h-64 bg-primary/20 blur-3xl rounded-full -mr-10 -mt-10 pointer-events-none"></div>
        <div className="relative z-10">
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <Badge className="bg-blue-600/30 text-blue-200 border-blue-500/50 hover:bg-blue-600/40">Source Document</Badge>
            <ReviewStatusBadge status={source.reviewStatus} className="bg-slate-800/50 border-slate-700 text-slate-300" />
          </div>
          <h1 className="text-3xl md:text-5xl font-serif font-bold leading-tight max-w-4xl">
            {source.name}
          </h1>
          
          <div className="mt-8 flex flex-wrap gap-4">
            {source.url && (
              <a 
                href={source.url} 
                target="_blank" 
                rel="noopener noreferrer"
                className="inline-flex items-center px-5 py-2.5 bg-white text-slate-900 rounded-lg font-medium hover:bg-slate-100 transition-colors shadow-sm"
              >
                View Original Document <ExternalLink className="w-4 h-4 ml-2" />
              </a>
            )}
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-10">
          {source.excerpt && (
            <section>
              <SectionHeading>Source Excerpt</SectionHeading>
              <Card className="p-6 bg-slate-50 font-mono text-sm leading-relaxed text-slate-700 whitespace-pre-wrap border-l-4 border-l-primary border-y-border border-r-border rounded-l-none">
                {source.excerpt}
              </Card>
            </section>
          )}

          <section>
            <SectionHeading className="flex items-center gap-2">
              <Database className="w-6 h-6 text-primary" /> Derived Canonical Records
            </SectionHeading>
            <p className="text-muted-foreground mb-6">
              These structured records were derived directly from this source document.
              {source.linkedRecordsTotal != null && source.linkedRecordsTotal > source.linkedRecords.length && (
                <span className="block mt-2 text-sm">
                  Showing most recent {source.linkedRecords.length.toLocaleString()} of {source.linkedRecordsTotal.toLocaleString()} records.
                </span>
              )}
            </p>
            {source.linkedRecords.length > 0 && (() => {
              const { totalDonationAmount, totalInterestAmount, totalTravelAmount, totalFinancialAmount } = source.linkedRecords.reduce(
                (acc, r) => {
                  const amt = r.amount ? parseFloat(String(r.amount).replace(/[^0-9.-]+/g, "")) : 0;
                  if (!Number.isFinite(amt)) return acc;
                  if (r.recordType === "donation") acc.totalDonationAmount += amt;
                  else if (r.recordType === "interest") acc.totalInterestAmount += amt;
                  else if (r.recordType === "travel") acc.totalTravelAmount += amt;
                  acc.totalFinancialAmount += amt;
                  return acc;
                },
                { totalDonationAmount: 0, totalInterestAmount: 0, totalTravelAmount: 0, totalFinancialAmount: 0 }
              );
              return (totalDonationAmount > 0 || totalInterestAmount > 0 || totalTravelAmount > 0) && (
                <div className="mb-6 p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm">
                  <span className="font-medium text-foreground">
                    Donations: {formatMoney(totalDonationAmount.toFixed(2))}
                    {" · "}
                    Interests: {formatMoney(totalInterestAmount.toFixed(2))}
                    {" · "}
                    Travel: {formatMoney(totalTravelAmount.toFixed(2))}
                    {totalFinancialAmount > 0 && <> · Total: {formatMoney(totalFinancialAmount.toFixed(2))}</>}
                  </span>
                </div>
              );
            })()}
            {source.linkedRecords.length > 0 ? (
              <div className="space-y-4">
                {source.linkedRecords.map((record) => (
                  <Card key={record.id} className="p-5 hover:border-primary/40 transition-all card-hover">
                    <div className="flex justify-between items-start mb-2">
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600 border border-slate-200">
                        {formatRecordTypeLabel(record.recordType)}
                      </span>
                      <span className="text-sm font-medium text-muted-foreground">{formatDate(record.date)}</span>
                    </div>
                    <h4 className="text-lg font-bold text-foreground">
                      <Link href={getRecordRoute(record.id)} className="hover:text-primary hover:underline">
                        {record.title}
                      </Link>
                    </h4>
                    {record.amount && (
                      <div className="mt-2 font-bold text-emerald-700">{formatMoney(record.amount)}</div>
                    )}
                  </Card>
                ))}
              </div>
            ) : (
              <EmptyState title="No records" description="No structured records have been extracted from this source yet." />
            )}
          </section>
        </div>

        <div className="space-y-8">
          <Card className="p-6 bg-slate-50 border-slate-200 shadow-sm">
            <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-4">Metadata</h3>
            <KeyValueList items={metaItems} />
          </Card>

          <ExplainDataPanel
            sources={[
              {
                id: source.id,
                name: source.name,
                url: source.url,
              },
            ]}
            note="This page is itself the source document. Any structured records listed here have been derived directly from it."
          />

          <section>
            <h3 className="text-lg font-serif font-bold text-foreground flex items-center gap-2 border-b border-border pb-2 mb-4">
              <LinkIcon className="w-5 h-5 text-primary" /> Mentioned Entities
            </h3>
            {source.linkedEntities.length > 0 ? (
              <div className="flex flex-col gap-2">
                {source.linkedEntities.map(entity => (
                  <Link 
                    key={entity.id}
                    href={getEntityRouteFromParts(entity.entityType, entity.slug)}
                    className="px-4 py-3 bg-white border border-border rounded-lg hover:border-primary hover:shadow-sm transition-all flex items-center justify-between group"
                  >
                    <span className="font-medium text-sm text-foreground group-hover:text-primary">{entity.name}</span>
                    <ArrowLeft className="w-4 h-4 text-muted-foreground group-hover:text-primary rotate-180 transition-colors" />
                  </Link>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground italic">No known entities linked.</p>
            )}
          </section>
        </div>
      </div>
    </Container>
  );
}
