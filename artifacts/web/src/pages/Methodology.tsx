import React from "react";
import { Link } from "wouter";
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
          This site operates on a strict evidence-first principle. Every single claim, relationship, and figure displayed on this site is directly traceable to a verifiable public record. We do not editorialize, we do not speculate, and we do not imply wrongdoing.
        </p>

        <SectionHeading className="mt-12">Sources and how names are matched</SectionHeading>
        <p>
          <strong>Matched by official ID (verified):</strong> MPs' Register of Financial Interests, House of Lords
          Register of Interests, Northern Ireland Assembly register, Scottish Parliament register, Electoral
          Commission donations, Companies House, and public contract awards from Contracts Finder (only for companies
          already on this site, matched by company number).
        </p>
        <p>
          <strong>Matched by name only (inferred):</strong> the List of Ministers' Interests, ministers' gifts,
          hospitality and meetings, and business appointment advice to former ministers (all published on GOV.UK).
          These do not carry a parliamentary ID, so the minister is matched to an MP or peer by name. A link is made
          only when exactly one person fits; otherwise the record is kept without a link. Inferred links are marked
          "Inferred" with a dashed border, and are left out of "How are two names connected?" unless you ask for them.
        </p>
        <p>
          <strong>Not yet included:</strong> the Welsh Senedd register and the Register of Consultant Lobbyists.{" "}
          <Link href="/coverage">See what's covered</Link>: each source, the dates it covers, how many records, and when it was last updated.
        </p>
        <p>
          <strong>Which way a link goes:</strong> fixed by the kind of record, never guessed. A gift, hospitality,
          travel, donation or payment on a register goes from the organisation to the person. A shareholding goes from
          the person to the company. A contract goes from the buyer to the supplier. Support on the APPG register goes
          from the organisation to the group. Meetings and names in common have no direction.
        </p>
        <p>
          <strong>Departments:</strong> the ministers' releases spell department names in many ways (for example "DBT"
          and "Department for Business &amp; Trade"). Each is matched to one standard name from a fixed list. Contracts
          are listed under a department only when the buyer's name is exactly that department's name.
        </p>
        <p>
          <strong>Cross-checks:</strong> each check lines up records from two or more registers and shows the dates. Late
          registrations compare the date an MP gave for receiving or accepting a gift (over £300) or donation (over
          £1,500) with the date it was registered, against the Commons 28-day rule; corrections or explanations may not
          show in those dates. Aggregated donations use the Electoral Commission's own "reported by aggregation" flag.
          Department checks match organisations by their page here or, where the release gives only a name, by the
          written name, and those rows are marked. A zero in the quarters table means none in our data. The debates
          check searches Hansard for each MP's own spoken words containing the name of an organisation they have a
          record with, and keeps a result only if the whole name appears; it may refer to something else of that name.
          Votes are left out because they do not name organisations. Companies are grouped by
          owner only from Companies House: a parent company by its registration number and a director by Companies
          House's officer ID (both their own links), and a person with significant control by name and month and year
          of birth (inferred, and marked). Company secretaries are left out. No check suggests wrongdoing.
        </p>
        <p>
          <strong>Money trails and timelines:</strong> a trail gathers the records that name one person or organisation,
          plus companies Companies House lists under the same owner or director, and for a person the organisations that
          appear most often in their records. The timeline places each record on the date it gives, one band per name,
          with a different colour and shape for each kind of record. A trail shows order in time, not cause.
        </p>
        <p>
          <strong>Industries:</strong> each company's industry is the first code it gives Companies House, grouped into
          the standard UK industry sections. Companies without Companies House details show as "Industry not known".
        </p>
        <p>
          <strong>Second jobs:</strong> payments are read from the Register of Members' Financial Interests (categories
          1.1 and 1.2) and shown exactly as declared. Regular payments are not added up into yearly totals.
        </p>
        <p>
          <strong>Suggested links:</strong> where a name in one record equals the name of a page here, ignoring capitals,
          spaces, punctuation and "Ltd" or "PLC", the two are shown as a suggested link, labelled "name match only". Names
          given together in one line (for example a meeting with several organisations) are split at commas and "and".
          Nothing is merged, and a suggestion is never counted as a verified link.
        </p>
        <p>
          <strong>Map:</strong> seats use 2024 boundaries, laid out as hexagons by Open Innovations (MIT licence). A seat
          is matched to MPs by the constituency name in Parliament's records, and lists former MPs for the seat too. A
          highlight means yes or no only. Nothing on the site is scored or ranked; where you can sort a table, the
          order is your choice.
        </p>
        <p>
          <strong>History:</strong> when a declaration disappears from a register it is not deleted. Its record says
          it is no longer listed, with the dates it was seen.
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
              The final layer is the graph of connections. We generate relationships based on the canonical records. This allows users to see which people and organisations are linked in the public record. A link shows that a record exists; it does not suggest cause, motive or wrongdoing.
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
        <p>Inferred links are always marked with a warning badge and a confidence level (high / medium / low). The level describes how the link was made, not anything about the people involved.</p>

        <SectionHeading>Matching people and organisations</SectionHeading>
        <ul>
          <li><strong>Verified:</strong> matched using an identifier issued by the register itself, such as a UK Parliament member ID, an Electoral Commission donor ID or a Companies House company number.</li>
          <li><strong>Inferred — name match only:</strong> for example, a company director whose name is the same as an MP’s. Companies House does not say whether an officer is an MP, so this may be a different person. These links are shown with a label until a reviewer confirms or rejects them.</li>
          <li><strong>Pages for the same body:</strong> the Electoral Commission often gives one body a new donor number, and other registers only give a name, so one body can appear many times. After each update, organisation pages are combined when they carry the same Companies House number (verified), or when their names match exactly (ignoring case, “The”, Ltd/Limited/PLC/LLP and punctuation) and the Electoral Commission lists the body as an organisation, not an individual. A name-only combine is inferred: the page says so, links that come only from it are marked inferred, and a reviewer can separate the pages again for good. Nothing is deleted.</li>
          <li><strong>People are never combined on name alone:</strong> people and individual donors who share a name stay separate entries and are flagged for a person to review.</li>
        </ul>
        <p>A link between two entries means a public record connects them. It does not suggest cause, motive or wrongdoing.</p>

        <SectionHeading>Data Gaps & Transparency</SectionHeading>
        <p>
          When a monetary value or other detail is missing, we show a clear label rather than leaving a blank. These labels help you understand both what we know and what we do not:
        </p>
        <ul>
          <li><strong>Amount not specified:</strong> No amount was recorded for this entry. The source may not have included it.</li>
          <li><strong>Value not disclosed:</strong> The source explicitly states that the value was withheld.</li>
          <li><strong>Below reporting threshold:</strong> The amount is below the legal threshold for public disclosure (e.g. Electoral Commission reporting limits).</li>
          <li><strong>Not publicly available:</strong> We know this data exists but it is not released into the public domain.</li>
          <li><strong>Spousal interests not disclosed:</strong> Spouse or partner interests are declared separately and may not be linked here.</li>
        </ul>
        <p>We distinguish between known data and known gaps so you can assess completeness.</p>

        <SectionHeading>Data Sources</SectionHeading>
        <p>We ingest from the following public registers and authorities:</p>
        <ul>
          <li><strong>Electoral Commission:</strong> Donations to parties, MPs and other office holders, local party associations and campaigners. <a href="https://www.electoralcommission.org.uk" className="text-primary underline" target="_blank" rel="noreferrer">electoralcommission.org.uk</a> — updated as they report. This site reads the register from 2001 onwards, the earliest its search returns. The register names an MP but does not give Parliament&rsquo;s member number, so a donation is linked to an MP&rsquo;s page only when exactly one MP on this site has the same name once titles such as &ldquo;Mr&rdquo; or &ldquo;MP&rdquo; are taken off, and that link is marked &ldquo;matched by name only&rdquo;. Other recipients get a page keyed on the Commission&rsquo;s own ID.</li>
          <li><strong>Register of Members&apos; Financial Interests:</strong> MPs&apos; donations, interests, travel. Parliamentary record — typically updated monthly.</li>
          <li><strong>Older register entries (2000 onwards):</strong> Entries no longer on the current Register of Members&apos; Financial Interests come from mySociety&rsquo;s all-time register (<a href="https://github.com/mysociety/parl_register_interests" className="text-primary underline" target="_blank" rel="noreferrer">mySociety, CC BY 4.0</a>), built from the registers Parliament published. The MP is matched by Parliament&rsquo;s member number; for MPs who left before about 2010 it is matched by exact name and dates in Parliament&rsquo;s member list, and marked so. An organisation page is linked only when a name in the entry&rsquo;s text exactly matches it, and is always marked &ldquo;matched by name only&rdquo;. Amounts in these entries are not added to any total, because the same arrangement is often re-entered in each edition.</li>
          <li><strong>House of Commons votes:</strong> How each MP voted in each division since the July 2024 general election, from Parliament&rsquo;s <a href="https://votes.parliament.uk" className="text-primary underline" target="_blank" rel="noreferrer">Commons Votes</a> service. Lords votes are not included.</li>
          <li><strong>Public contracts:</strong> Award notices from Contracts Finder, kept when the supplier is already on this site (matched by Companies House number) or the award is £10 million or more (the supplier is then added by its Companies House number).</li>
          <li><strong>Register of All-Party Parliamentary Groups (APPGs):</strong> APPG officers, support, and funding. Parliamentary record.</li>
          <li><strong>Companies House:</strong> Company directors, officers, persons with significant control. <a href="https://www.gov.uk/government/organisations/companies-house" className="text-primary underline" target="_blank" rel="noreferrer">gov.uk/companies-house</a> — updated continuously.</li>
          <li><strong>Local councils:</strong> Council memberships, committees, planning applications. Sourced per council.</li>
        </ul>

        <SectionHeading>How Matching Works</SectionHeading>
        <p>Raw data uses inconsistent names (e.g. &quot;Acme Ltd&quot; vs &quot;Acme Limited&quot;). We:</p>
        <ul>
          <li><strong>Entity resolution:</strong> Map raw donor and recipient names to canonical Person/Organisation records using slugs and admin verification.</li>
          <li><strong>Merge process:</strong> Duplicate entities are merged via the admin verification panel. Records are reattached to the canonical entity.</li>
          <li><strong>Inferred links:</strong> When Person A is a director of Company X and Company X donated to Person B, we can show an inferred link A→B. These are always marked and carry a lower confidence.</li>
          <li><strong>Confidence bands:</strong> High = reviewed by a person; Medium = from an official register, not individually reviewed; Low = inferred or disputed.</li>
        </ul>

        <SectionHeading>Limitations</SectionHeading>
        <ul>
          <li><strong>Coverage gaps:</strong> Spousal interests, some registers, and non-reportable activity are not fully captured.</li>
          <li><strong>Update lag:</strong> There is a delay between source publication and our ingest. Parliamentary registers can be days to weeks behind.</li>
          <li><strong>Data quality:</strong> Rows from official registers that nobody has reviewed may have minor formatting issues. Rows reviewed by a person have been checked against the source.</li>
          <li><strong>Known issues:</strong> See our <Link href="/corrections">corrections page</Link> for reported and resolved issues.</li>
        </ul>

        <SectionHeading>Update Frequency</SectionHeading>
        <p>Ingestion runs on demand via the admin panel. Electoral Commission and Companies House data can be refreshed when new bulk files are available. There is no fixed schedule; updates are performed periodically by the team.</p>

        <SectionHeading>Review Statuses</SectionHeading>
        <p>To provide transparency on the quality of our data, every record has a review status:</p>
        <ul>
          <li><strong>From official register — not individually reviewed:</strong> Copied automatically from an official register (UK Parliament, Electoral Commission, Companies House). Nobody has checked this row by hand, so small formatting errors are possible. The source link shows the original.</li>
          <li><strong>Reviewed by a person:</strong> Checked by a researcher against the original source document.</li>
          <li><strong>Disputed:</strong> Under investigation after a report or conflicting sources. Disputed rows are hidden until resolved.</li>
          <li><strong>Corrected:</strong> Modified from the original raw parse to fix a known error.</li>
        </ul>

        <SectionHeading className="mt-12">Walkthrough (how to use the site)</SectionHeading>
        <ol className="list-decimal pl-6 space-y-2">
          <li>
            <strong>Find an entry point:</strong> Use <Link href="/search">Search</Link> for people and organisations, or{" "}
            <Link href="/records">Public Records</Link> to browse donations, interests, and travel with filters.
          </li>
          <li>
            <strong>Read the evidence:</strong> Open a record or profile. Every figure should trace to a source; use links out to registers where we provide them.
          </li>
          <li>
            <strong>Explore structure:</strong> Open <Link href="/connections">Connections</Link> to follow links step by step, see them as a picture, or ask how two names are connected. Inferred links (name matches) are only used in chains when you tick the option.
          </li>
          <li>
            <strong>Save your line of inquiry:</strong> Use Save on profiles or records for <Link href="/my-investigations">My investigations</Link>; group items into folders locally.
          </li>
        </ol>

        <SectionHeading className="mt-12">Worked examples</SectionHeading>
        <div className="grid gap-4 not-prose mt-4">
          <Card className="p-5 border-border">
            <h3 className="text-lg font-semibold text-foreground m-0">Example A — Follow a donation</h3>
            <p className="text-sm text-muted-foreground mt-2 mb-0">
              Filter <Link href="/records">records</Link> to <em>Donations</em>, set a date range, and open a row. Check directness, amount, and linked organisation. If the organisation has a profile, open it to see other donations and interests in one place.
            </p>
          </Card>
          <Card className="p-5 border-border">
            <h3 className="text-lg font-semibold text-foreground m-0">Example B — Compare two entities</h3>
            <p className="text-sm text-muted-foreground mt-2 mb-0">
              From two profiles or search results, use Compare where available, or run <strong>Find path</strong> in Graph Explorer to see whether the dataset contains a short chain between them (within the depth limit).
            </p>
          </Card>
          <Card className="p-5 border-border">
            <h3 className="text-lg font-semibold text-foreground m-0">Example C — Local planning</h3>
            <p className="text-sm text-muted-foreground mt-2 mb-0">
              Under <Link href="/local">Local</Link>, pick a council and open planning applications. Coverage depends on imports; empty results usually mean the council is not in the seed yet, not that nothing was filed.
            </p>
          </Card>
        </div>

        <p className="mt-8 text-sm text-muted-foreground">
          Questions about a specific row? Use <strong>Report issue</strong> on the relevant page where available, or see{" "}
          <Link href="/corrections">Corrections</Link>.
        </p>
      </div>
    </Container>
  );
}
