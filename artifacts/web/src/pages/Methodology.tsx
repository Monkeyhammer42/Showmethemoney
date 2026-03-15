import React from "react";
import { Container, PageIntro, SectionHeading, Card } from "@/components/shared";

export default function Methodology() {
  return (
    <Container className="py-16 max-w-4xl">
      <PageIntro 
        title="Methodology" 
        description="Understanding how we collect, structure, and display data." 
      />

      <div className="prose prose-slate prose-lg max-w-none text-slate-700">
        <p className="lead">
          The UK Political Influence Tracker operates on a strict evidence-first principle. Every single claim, relationship, and figure displayed on this site is directly traceable to a verifiable public record. We do not editorialize, we do not speculate, and we do not imply wrongdoing.
        </p>

        <SectionHeading className="mt-12">The Three-Layer Transparency Model</SectionHeading>
        
        <div className="grid gap-6 mt-6 mb-12">
          <Card className="p-6 bg-blue-50/50 border-blue-100">
            <h3 className="text-xl font-bold text-blue-900 mt-0 mb-2">1. Raw Source Layer</h3>
            <p className="mb-0">
              The foundational layer consists of the original source documents. This includes the Electoral Commission register, the Register of Members' Financial Interests, and the Register of All-Party Parliamentary Groups (APPGs). We ingest these exactly as they are published by the respective authorities.
            </p>
          </Card>

          <Card className="p-6 bg-emerald-50/50 border-emerald-100">
            <h3 className="text-xl font-bold text-emerald-900 mt-0 mb-2">2. Canonical Record Layer</h3>
            <p className="mb-0">
              Because raw data is often messy, duplicated, or formatted inconsistently, we normalize it into "canonical records." A canonical record might be a specific donation of £5,000 from Company X to Politician Y. <strong>Crucially, every canonical record maintains a hard foreign-key link to the specific source document it was derived from.</strong>
            </p>
          </Card>

          <Card className="p-6 bg-purple-50/50 border-purple-100">
            <h3 className="text-xl font-bold text-purple-900 mt-0 mb-2">3. Derived Relationship Layer</h3>
            <p className="mb-0">
              The final layer is the graph of connections. We generate relationships based on the canonical records. This allows users to see the network of influence.
            </p>
          </Card>
        </div>

        <SectionHeading>Direct vs. Inferred Links</SectionHeading>
        <p>
          We draw a hard boundary between <em>direct</em> and <em>inferred</em> relationships. 
        </p>
        <ul>
          <li><strong>Direct:</strong> A connection explicitly stated in a record (e.g., Company X donated to Politician Y).</li>
          <li><strong>Inferred:</strong> A connection logically deduced through a shared entity (e.g., Person Z is a director of Company X, and Company X donated to Politician Y. The link between Person Z and Politician Y is inferred).</li>
        </ul>
        <p>Inferred links are always marked with a warning badge and accompanied by a confidence score.</p>

        <SectionHeading>Review Statuses</SectionHeading>
        <p>To provide transparency on the quality of our data, every record has a review status:</p>
        <ul>
          <li><strong>Auto-Ingested:</strong> Parsed by our systems without human review. High likelihood of minor formatting artifacts.</li>
          <li><strong>Human Checked:</strong> Verified by a researcher against the original source document.</li>
          <li><strong>Disputed:</strong> Currently under investigation due to user reports or conflicting sources.</li>
          <li><strong>Corrected:</strong> Modified from the original raw parse to fix a known error.</li>
        </ul>
      </div>
    </Container>
  );
}
