import React from "react";
import { useParams, Link } from "wouter";
import { useGetRecord, getGetRecordQueryKey } from "@workspace/api-client-react";
import { Container, SectionHeading, Card, ReviewStatusBadge, KeyValueList, SourceLink, Badge, EmptyState } from "@/components/shared";
import { 
  formatRecordTypeLabel, 
  formatDate, 
  formatDirectnessLabel, 
  formatConfidenceBandLabel,
  formatEntityTypeLabel
} from "@/lib/format";
import { getEntityRouteFromParts } from "@/lib/routes";
import { Loader2, ArrowLeft, AlertCircle, Link as LinkIcon, FileText } from "lucide-react";

type DetailItem = { label: string; value: React.ReactNode; fullWidth?: boolean };

export default function RecordDetail() {
  const params = useParams();
  const id = parseInt(params.id || "0", 10);
  
  const { data: record, isLoading, isError } = useGetRecord(id, {
    query: { queryKey: getGetRecordQueryKey(id), enabled: id > 0 }
  });

  if (isLoading) {
    return (
      <Container className="py-20 flex flex-col items-center justify-center text-muted-foreground">
        <Loader2 className="w-10 h-10 animate-spin mb-4 text-primary" />
        <p>Loading record details...</p>
      </Container>
    );
  }

  if (isError || !record) {
    return (
      <Container className="py-12">
        <EmptyState 
          icon={AlertCircle}
          title="Record not found" 
          description="The requested record could not be found or there was an error communicating with the database." 
        />
        <div className="mt-6 text-center">
          <Link href="/records" className="text-primary font-medium hover:underline inline-flex items-center">
            <ArrowLeft className="w-4 h-4 mr-2" /> Back to records index
          </Link>
        </div>
      </Container>
    );
  }

  let detailItems: DetailItem[] = [];
  if (record.donationDetail) {
    detailItems = [
      { label: "Donor Name", value: record.donationDetail.donorName },
      { label: "Donor Type", value: record.donationDetail.donorType },
      { label: "Amount", value: record.donationDetail.amount },
      { label: "Received Date", value: formatDate(record.donationDetail.receivedDate) },
      { label: "Accepted Date", value: formatDate(record.donationDetail.acceptedDate) },
    ];
  } else if (record.interestDetail) {
    detailItems = [
      { label: "Interest Type", value: record.interestDetail.interestType },
      { label: "Registered Date", value: formatDate(record.interestDetail.registeredDate) },
      { label: "Description", value: record.interestDetail.description, fullWidth: true },
    ];
  } else if (record.travelDetail) {
    detailItems = [
      { label: "Destination", value: record.travelDetail.destination },
      { label: "Purpose", value: record.travelDetail.purpose },
      { label: "Cost", value: record.travelDetail.cost },
      { label: "Sponsor", value: record.travelDetail.sponsor },
      { label: "Travel Dates", value: record.travelDetail.travelDates },
    ];
  }

  const metaItems: DetailItem[] = [
    { label: "Date Recorded", value: formatDate(record.date) },
    { label: "Directness", value: formatDirectnessLabel(record.directness) },
    { label: "Confidence Band", value: formatConfidenceBandLabel(record.confidenceBand) },
    { label: "System ID", value: `#${record.id}` },
  ];

  return (
    <Container className="py-12">
      <div className="mb-6">
        <Link href="/records" className="text-muted-foreground hover:text-foreground text-sm font-medium transition-colors inline-flex items-center">
          <ArrowLeft className="w-4 h-4 mr-1" /> Back to Records
        </Link>
      </div>

      <div className="bg-white border border-border rounded-2xl overflow-hidden shadow-sm">
        <div className="bg-slate-50 border-b border-border p-6 sm:p-8">
          <div className="flex flex-wrap gap-3 mb-4">
            <Badge variant="outline" className="bg-white">{formatRecordTypeLabel(record.recordType)}</Badge>
            <ReviewStatusBadge status={record.reviewStatus} className="bg-white" />
          </div>
          <h1 className="text-3xl md:text-4xl font-serif font-bold text-foreground leading-tight">
            {record.title}
          </h1>
          {record.amount && (
            <div className="mt-4 text-2xl font-bold text-emerald-700">{record.amount}</div>
          )}
          {record.summary && (
            <p className="mt-4 text-lg text-slate-600 max-w-4xl leading-relaxed">{record.summary}</p>
          )}
        </div>

        <div className="p-6 sm:p-8 grid md:grid-cols-3 gap-12">
          <div className="md:col-span-2 space-y-12">
            <section>
              <SectionHeading className="flex items-center gap-2 border-b border-border pb-3">
                <FileText className="w-5 h-5 text-primary" /> Specific Details
              </SectionHeading>
              {detailItems.length > 0 ? (
                <div className="mt-6 bg-slate-50 rounded-xl p-6 border border-slate-100">
                  <KeyValueList items={detailItems} />
                </div>
              ) : (
                <p className="mt-6 text-muted-foreground italic">No specific sub-details available for this record type.</p>
              )}
            </section>

            <section>
              <SectionHeading className="flex items-center gap-2 border-b border-border pb-3">
                <LinkIcon className="w-5 h-5 text-primary" /> Linked Entities
              </SectionHeading>
              <div className="mt-6 space-y-3">
                {record.linkedEntities.map(entity => (
                  <Link 
                    key={entity.id} 
                    href={getEntityRouteFromParts(entity.entityType, entity.slug)}
                    className="block group"
                  >
                    <Card className="p-4 flex items-center justify-between group-hover:border-primary/40 transition-colors">
                      <div>
                        <div className="font-bold text-foreground group-hover:text-primary transition-colors">{entity.name}</div>
                        <div className="text-xs font-medium text-muted-foreground uppercase tracking-wider mt-1">
                          {formatEntityTypeLabel(entity.entityType)}
                        </div>
                      </div>
                      <ArrowLeft className="w-5 h-5 text-slate-300 group-hover:text-primary rotate-180 transition-colors" />
                    </Card>
                  </Link>
                ))}
              </div>
            </section>
          </div>

          <div className="space-y-8">
            <section>
              <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-4">Metadata</h3>
              <KeyValueList items={metaItems} />
            </section>
            
            <section className="bg-blue-50 border border-blue-100 rounded-xl p-5">
              <h3 className="text-sm font-bold text-blue-900 uppercase tracking-wider mb-3">Verifiable Source</h3>
              <p className="text-sm text-blue-800 mb-4">
                This record was derived from a public document. View the source metadata to verify.
              </p>
              <SourceLink id={record.source.id} name={record.source.name} externalUrl={record.source.url} />
            </section>
          </div>
        </div>
      </div>
    </Container>
  );
}
