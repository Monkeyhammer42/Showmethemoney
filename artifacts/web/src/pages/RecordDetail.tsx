import React from "react";
import { useParams, Link } from "wouter";
import { useGetRecord, getGetRecordQueryKey } from "@workspace/api-client-react";
import { RecordListingAndCite } from "@/components/RecordListingAndCite";
import { Container, SectionHeading, Card, ReviewStatusBadge, KeyValueList, SourceLink, Badge, EmptyState } from "@/components/shared";
import { 
  formatRecordTypeLabel, 
  formatDate, 
  formatDirectnessLabel, 
  formatConfidenceBandLabel,
  formatEntityTypeLabel,
  formatMoney,
  extractAmountFromText
} from "@/lib/format";
import { formatAmountOrGap } from "@/lib/dataGaps";
import { getEntityRouteFromParts } from "@/lib/routes";
import { Loader2, ArrowLeft, AlertCircle, Link as LinkIcon, FileText, Database } from "lucide-react";
import ExplainDataPanel from "@/components/ExplainDataPanel";
import { useQuery } from "@tanstack/react-query";
import { parsedRawDataToDetailItems } from "@/lib/formatRawSource";
import { ReportIssueSubjectSetter } from "@/contexts/ReportIssueContext";

type DetailItem = { label: string; value: React.ReactNode; fullWidth?: boolean };

/** True when the day falls in British Summer Time. */
function inSummerTime(iso?: string | null): boolean {
  if (!iso) return false;
  const day = new Date(iso.slice(0, 10) + "T12:00:00Z");
  if (Number.isNaN(day.getTime())) return false;
  const hour = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", hourCycle: "h23" }).format(day);
  return hour === "13";
}

export default function RecordDetail() {
  const params = useParams();
  const id = parseInt(params.id || "0", 10);
  
  const { data: record, isLoading, isError } = useGetRecord(id, {
    query: { queryKey: getGetRecordQueryKey(id), enabled: id > 0 }
  });

  const { data: lineage } = useQuery({
    queryKey: ["record-lineage", id],
    enabled: id > 0 && Boolean(record?.id),
    queryFn: async () => {
      const res = await fetch(`/api/records/${id}/lineage`);
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return (await res.json()) as Promise<{
        recordId: number;
        sourceId: number;
        sourceName: string;
        rawSourceRowId: number | null;
        rawCreatedAt: string | null;
        recordDate: string | null;
      }>;
    },
  });

  const { data: rawSnippet } = useQuery({
    queryKey: ["record-raw-snippet", id],
    enabled: id > 0 && Boolean(record?.id),
    queryFn: async () => {
      const res = await fetch(`/api/records/${id}/raw-snippet?maxChars=2000`);
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return (await res.json()) as Promise<{
        recordId: number;
        rawSourceRowId: number | null;
        rawCreatedAt: string | null;
        rawSnippet: string | null;
        truncated: boolean;
      }>;
    },
  });

  const { data: rawFull } = useQuery({
    queryKey: ["record-raw-full", id],
    enabled: id > 0 && Boolean(record?.id),
    queryFn: async () => {
      const res = await fetch(`/api/records/${id}/raw`);
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return (await res.json()) as Promise<{
        recordId: number;
        rawSourceRowId: number | null;
        rawData: string | null;
      }>;
    },
  });

  const confidenceDecay = React.useMemo(() => {
    if (!record?.date) return null;
    const d = new Date(record.date);
    if (Number.isNaN(d.getTime())) return null;
    const ageDays = Math.round((Date.now() - d.getTime()) / (1000 * 60 * 60 * 24));
    const cb = (record.confidenceBand || "").toLowerCase();
    if (cb === "high") return null;
    if (ageDays >= 730) {
      return { label: "Confidence decay: High", level: "High" as const, description: "Older extracted records may be based on older source snapshots." };
    }
    if (ageDays >= 365) {
      return { label: "Confidence decay: Medium", level: "Medium" as const, description: "Confidence may drift over time as records and interpretation evolve." };
    }
    return { label: "Confidence decay: Low", level: "Low" as const };
  }, [record?.date, record?.confidenceBand]);

  // Parse full raw source data (e.g. Electoral Commission JSON) for display — must be before early returns (hooks rule)
  const rawSourceItems: DetailItem[] = React.useMemo(() => {
    if (!rawFull?.rawData) return [];
    try {
      const parsed = JSON.parse(rawFull.rawData) as Record<string, unknown>;
      if (typeof parsed !== "object" || parsed === null) return [];
      const isEC = "ECRef" in parsed || "RegulatedEntityName" in parsed;
      const isRmfiOrAppg = "member" in parsed || "category" in parsed || "fields" in parsed;
      if (!isEC && !isRmfiOrAppg) return [];
      return parsedRawDataToDetailItems(parsed);
    } catch {
      return [];
    }
  }, [rawFull?.rawData]);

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
          description="This record may have been removed or the link is invalid." 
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
      { label: "Amount", value: record.donationDetail.amount ? formatMoney(record.donationDetail.amount) : "Value not disclosed" },
      { label: "Received Date", value: formatDate(record.donationDetail.receivedDate) },
      { label: "Accepted Date", value: formatDate(record.donationDetail.acceptedDate) },
    ];
    if (/electoral commission/i.test(record.source?.name ?? "") && [record.donationDetail.receivedDate, record.donationDetail.acceptedDate].some(inSummerTime)) {
      detailItems.push({
        label: "About these dates",
        value:
          "These dates are as given in the Electoral Commission's data download. The Commission's own web page can show the day before for dates in British Summer Time (late March to late October).",
        fullWidth: true,
      });
    }
  } else if (record.interestDetail) {
    const amountRaw = record.amount ?? extractAmountFromText(record.interestDetail.description);
    const amountDisplay = amountRaw
      ? formatMoney(amountRaw)
      : formatAmountOrGap(null, { disclosureNote: record.disclosureNote });
    detailItems = [
      { label: "Interest Type", value: record.interestDetail.interestType },
      { label: "Amount", value: amountDisplay },
      { label: "Registered Date", value: formatDate(record.interestDetail.registeredDate) },
      { label: "Description", value: record.interestDetail.description, fullWidth: true },
    ];
  } else if (record.travelDetail) {
    const costDisplay = formatAmountOrGap(record.travelDetail.cost, { disclosureNote: record.disclosureNote });
    detailItems = [
      { label: "Destination", value: record.travelDetail.destination },
      { label: "Purpose", value: record.travelDetail.purpose },
      { label: "Cost", value: costDisplay },
      { label: "Sponsor", value: record.travelDetail.sponsor },
      { label: "Travel Dates", value: record.travelDetail.travelDates },
    ];
  } else if ((record as any).appgOfficerDetail) {
    const officerDetail = (record as any).appgOfficerDetail as {
      role?: string;
      appointedDate?: string | null;
    };
    detailItems = [
      { label: "Officer Role", value: officerDetail.role ?? "Officer" },
      { label: "Appointed Date", value: formatDate(officerDetail.appointedDate ?? null) },
    ];
  } else if ((record as any).appgSupportDetail) {
    const supportDetail = (record as any).appgSupportDetail as {
      supportType?: string;
      value?: string | null;
      provider?: string | null;
    };
    detailItems = [
      { label: "Support Type", value: supportDetail.supportType ?? "Declared support" },
      { label: "Provider", value: supportDetail.provider ?? "Not stated" },
      { label: "Value", value: supportDetail.value ? formatMoney(supportDetail.value) : "Not stated" },
    ];
  }

  const metaItems: DetailItem[] = [
    { label: "Date Recorded", value: formatDate(record.date) },
    { label: "Directness", value: formatDirectnessLabel(record.directness) },
    { label: "Confidence Band", value: formatConfidenceBandLabel(record.confidenceBand) },
    ...(record.ecRef
      ? [{ label: "Register reference (EC)", value: <span className="font-mono text-sm">{record.ecRef}</span> }]
      : []),
    { label: "System ID", value: `#${record.id}` },
  ];

  return (
    <>
      <ReportIssueSubjectSetter subjectType="record" subjectId={record.id} />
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
          {(() => {
            const amt = record.amount ?? (record.interestDetail && extractAmountFromText(record.interestDetail.description));
            const display = amt ? formatMoney(amt) : formatAmountOrGap(null, { disclosureNote: record.disclosureNote });
            return <div className="mt-4 text-2xl font-bold text-emerald-700">{display}</div>;
          })()}
          {record.summary && (
            <p className="mt-4 text-lg text-slate-600 max-w-4xl leading-relaxed">{record.summary}</p>
          )}
          {record.disclosureNote && /\bdate\b/i.test(record.disclosureNote) && (
            <p className="mt-3 max-w-4xl border-l-4 border-[#505a5f] pl-3 text-sm">
              <strong>About the date:</strong> {record.disclosureNote}
            </p>
          )}
        </div>

        <div className="p-6 sm:p-8 grid grid-cols-1 md:grid-cols-3 gap-12 [&>*]:min-w-0">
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

            {rawSourceItems.length > 0 && (
              <section>
                <SectionHeading className="flex items-center gap-2 border-b border-border pb-3">
                  <Database className="w-5 h-5 text-primary" /> Source data ({record.source.sourceType})
                </SectionHeading>
                <p className="mt-2 text-sm text-muted-foreground">
                  Parsed fields from the original source row.
                </p>
                <div className="mt-6 bg-slate-50 rounded-xl p-6 border border-slate-100">
                  <KeyValueList items={rawSourceItems} />
                </div>
              </section>
            )}

            <section>
              <SectionHeading className="flex items-center gap-2 border-b border-border pb-3">
                <LinkIcon className="w-5 h-5 text-primary" /> Linked Entities
              </SectionHeading>
              {record.directness === "inferred" && (
                <p className="mt-4 border-l-4 border-dashed border-[#6f4d00] bg-[#fff7e0] p-3 text-sm text-[#0b0c0c]">
                  <strong>Inferred link.</strong> The source does not give an official ID, so the names below were matched by
                  name only. It may not be the same person or organisation.
                </p>
              )}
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
            <section className="border-2 border-[#0b0c0c] bg-white p-4" aria-labelledby="at-source">
              <h3 id="at-source" className="font-bold">Check it at the source</h3>
              {record.sourceRecordUrl ? (
                <>
                  <p className="mt-2">
                    <a href={record.sourceRecordUrl} target="_blank" rel="noopener noreferrer" className="link font-bold">
                      Open on {record.source.name} (opens in a new tab)
                    </a>
                  </p>
                  {record.sourceRecordUrlNote && <p className="mt-1 text-sm">{record.sourceRecordUrlNote}</p>}
                </>
              ) : (
                <p className="mt-2 text-sm">
                  This source has no page for single records. The record came from{" "}
                  {record.source.url ? (
                    <a href={record.source.url} target="_blank" rel="noopener noreferrer" className="link">
                      {record.source.name}
                    </a>
                  ) : (
                    record.source.name
                  )}
                  ; the source data block on this page shows the row as we received it.
                </p>
              )}
            </section>
            <RecordListingAndCite id={record.id} title={record.title} sourceName={record.source.name} />
            <section>
              <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-4">Metadata</h3>
              <KeyValueList items={metaItems} />
            </section>

            <ExplainDataPanel
              sources={[
                {
                  id: record.source.id,
                  name: record.source.name,
                  url: record.sourceRecordUrl ?? record.source.url,
                },
              ]}
              note="This specific record is derived from the source below. You can follow the link to inspect the original context."
              confidenceDecay={confidenceDecay ?? undefined}
              provenance={{
                recordId: record.id,
                sourceId: record.source.id,
                rawSourceRowId: lineage?.rawSourceRowId ?? null,
                rawCreatedAt: lineage?.rawCreatedAt ?? null,
                recordDate: lineage?.recordDate ?? record.date,
              }}
              extractionVsSource={{
                extractedSummary: `${formatRecordTypeLabel(record.recordType)}${record.amount ? ` · ${formatMoney(record.amount)}` : ""}`,
                rawSnippet: rawSnippet?.rawSnippet ?? null,
              }}
            />
          </div>
        </div>
      </div>
    </Container>
    </>
  );
}
