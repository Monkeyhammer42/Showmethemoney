import React from "react";
import { Container, PageIntro, SectionHeading, Card } from "@/components/shared";

export default function Corrections() {
  return (
    <Container className="py-16 max-w-4xl">
      <PageIntro 
        title="Corrections & Review" 
        description="Our process for handling data inaccuracies and disputes." 
      />

      <div className="prose prose-slate prose-lg max-w-none text-slate-700">
        <p className="lead">
          While we strive for absolute accuracy by strictly relying on public records, parsing government data at scale can result in occasional artifacts, misattributions, or outdated information.
        </p>

        <Card className="my-8 p-8 border-yellow-200 bg-yellow-50 shadow-sm">
          <h3 className="text-xl font-bold text-yellow-900 mt-0 mb-4">Report an inaccuracy</h3>
          <p className="text-yellow-800 mb-0">
            If you represent an entity listed on this site or are an independent researcher who has spotted an error, use{" "}
            <strong>Report an issue</strong> in the site header from the relevant profile or record page. Your report is
            sent securely through our system with the page URL and context attached.
          </p>
          <p className="text-yellow-800 mt-4 mb-0">
            Please include in your message:
            <ul className="mt-2 mb-0">
              <li>The URL of the page containing the error (pre-filled when you report from that page)</li>
              <li>The specific claim that is incorrect</li>
              <li>A link to the correct public record or primary source proving the inaccuracy</li>
            </ul>
          </p>
        </Card>

        <SectionHeading>How We Handle Disputes</SectionHeading>
        
        <ol className="space-y-4 mt-6">
          <li>
            <strong>Immediate Tagging:</strong> Upon receiving a credible correction request with a primary source, we immediately change the relevant record's status to <span className="font-bold text-amber-800">Disputed</span>. This adds a warning badge to the record across the entire platform.
          </li>
          <li>
            <strong>Human Review:</strong> A researcher will manually cross-reference the disputed record with the original source document and the new evidence provided.
          </li>
          <li>
            <strong>Resolution:</strong> If the error was in our parsing or ingestion layer, the record will be fixed and marked as <span className="font-bold text-emerald-600">Corrected</span>. If the error exists in the official government source itself, we must retain the government's official record, but we will append an editorial note linking to the correction evidence.
          </li>
        </ol>

        <SectionHeading className="mt-12">Automated Ingestion Notice</SectionHeading>
        <p>
          Many records on this platform are labelled <strong>From official register — not individually reviewed</strong>. This means they were extracted from public PDFs, CSVs, or APIs using automated scripts. Because government reporting formats frequently change without notice, formatting errors (such as merged names or split currency values) can occur. We rely on the community and human spot-checks to elevate these records to <strong>Reviewed by a person</strong> status over time.
        </p>
      </div>
    </Container>
  );
}
