import { db, pool } from "@workspace/db";
import {
  sources,
  sourceDocuments,
  sourceRecordsRaw,
  sourceWatchlist,
  people,
  organisations,
  appgs,
  records,
  donationDetails,
  interestDetails,
  travelDetails,
  appgOfficerDetails,
  appgSupportDetails,
  relationships,
} from "@workspace/db/schema";
import { and, eq } from "drizzle-orm";

type PersonRow = typeof people.$inferSelect;
type OrgRow = typeof organisations.$inferSelect;
type AppgRow = typeof appgs.$inferSelect;
type SourceRow = typeof sources.$inferSelect;

async function ensureWatchlist() {
  const existing = await db
    .select({ id: sourceWatchlist.id })
    .from(sourceWatchlist)
    .where(eq(sourceWatchlist.url, "https://search.electoralcommission.org.uk/"))
    .limit(1);
  if (existing.length > 0) {
    console.log("  Watchlist entry already exists for Electoral Commission.");
    return;
  }
  const [w] = await db
    .insert(sourceWatchlist)
    .values({
      name: "Electoral Commission - Donations (MPs)",
      url: "https://search.electoralcommission.org.uk/",
      sourceType: "electoral_commission",
      checkFrequency: "daily",
      isActive: true,
    })
    .returning();
  console.log(`  Created watchlist entry: ${w.id} (${w.name})`);
}

async function ensureSource(
  name: string,
  values: Omit<typeof sources.$inferInsert, "name">,
): Promise<SourceRow> {
  const found = await db.select().from(sources).where(eq(sources.name, name)).limit(1);
  if (found[0]) return found[0];
  const [s] = await db.insert(sources).values({ name, ...values }).returning();
  console.log(`  Created source: ${s.id} (${name})`);
  return s;
}

async function ensurePerson(
  slug: string,
  values: Omit<typeof people.$inferInsert, "slug">,
): Promise<PersonRow> {
  const found = await db.select().from(people).where(eq(people.slug, slug)).limit(1);
  if (found[0]) return found[0];
  const [p] = await db.insert(people).values({ slug, ...values }).returning();
  console.log(`  Created person: ${p.id} (${p.name})`);
  return p;
}

async function ensureOrg(
  slug: string,
  values: Omit<typeof organisations.$inferInsert, "slug">,
): Promise<OrgRow> {
  const found = await db.select().from(organisations).where(eq(organisations.slug, slug)).limit(1);
  if (found[0]) return found[0];
  const [o] = await db.insert(organisations).values({ slug, ...values }).returning();
  console.log(`  Created organisation: ${o.id} (${o.name})`);
  return o;
}

async function ensureAppg(
  slug: string,
  values: Omit<typeof appgs.$inferInsert, "slug">,
): Promise<AppgRow> {
  const found = await db.select().from(appgs).where(eq(appgs.slug, slug)).limit(1);
  if (found[0]) return found[0];
  const [a] = await db.insert(appgs).values({ slug, ...values }).returning();
  console.log(`  Created APPG: ${a.id} (${a.name})`);
  return a;
}

async function ensureDonation(args: {
  title: string;
  summary: string;
  person: PersonRow;
  org: OrgRow;
  source: SourceRow;
  amount: string;
  date: Date;
  donorName: string;
  donorType: string;
  rawSourceRowId?: number | null;
}) {
  const existing = await db
    .select()
    .from(records)
    .where(
      and(
        eq(records.title, args.title),
        eq(records.personId, args.person.id),
        eq(records.organisationId, args.org.id),
        eq(records.recordType, "donation"),
      ),
    )
    .limit(1);
  if (existing[0]) {
    const hasDetail = await db
      .select({ id: donationDetails.id })
      .from(donationDetails)
      .where(eq(donationDetails.recordId, existing[0].id))
      .limit(1);
    if (hasDetail.length === 0) {
      await db.insert(donationDetails).values({
        recordId: existing[0].id,
        donorName: args.donorName,
        donorType: args.donorType,
        amount: args.amount,
        receivedDate: args.date,
        acceptedDate: args.date,
      });
    }
    return existing[0];
  }
  const [rec] = await db
    .insert(records)
    .values({
      title: args.title,
      summary: args.summary,
      recordType: "donation",
      date: args.date,
      amount: args.amount,
      reviewStatus: "auto_ingested",
      directness: "direct",
      confidenceBand: "high",
      sourceId: args.source.id,
      rawSourceRowId: args.rawSourceRowId ?? null,
      personId: args.person.id,
      organisationId: args.org.id,
    })
    .returning();
  await db.insert(donationDetails).values({
    recordId: rec.id,
    donorName: args.donorName,
    donorType: args.donorType,
    amount: args.amount,
    receivedDate: args.date,
    acceptedDate: args.date,
  });
  await db.insert(relationships).values({
    relationType: "donated_to",
    sourceEntityId: args.org.id,
    sourceEntityType: "organisation",
    targetEntityId: args.person.id,
    targetEntityType: "person",
    recordId: rec.id,
    sourceId: args.source.id,
    directness: "direct",
    confidenceBand: "high",
    reviewStatus: "auto_ingested",
    label: `Donated £${args.amount}`,
  });
  console.log(`  Donation record: ${rec.id} — ${args.title}`);
  return rec;
}

async function ensureInterest(args: {
  title: string;
  summary: string;
  person: PersonRow;
  org: OrgRow | null;
  source: SourceRow;
  date: Date;
  interestType: string;
  description: string;
}) {
  const conds = [
    eq(records.title, args.title),
    eq(records.personId, args.person.id),
    eq(records.recordType, "interest"),
  ];
  if (args.org) conds.push(eq(records.organisationId, args.org.id));
  const existing = await db
    .select()
    .from(records)
    .where(and(...conds))
    .limit(1);
  let rec = existing[0];
  if (!rec) {
    const [r] = await db
      .insert(records)
      .values({
        title: args.title,
        summary: args.summary,
        recordType: "interest",
        date: args.date,
        amount: null,
        reviewStatus: "auto_ingested",
        directness: "direct",
        confidenceBand: "medium",
        sourceId: args.source.id,
        personId: args.person.id,
        organisationId: args.org?.id ?? null,
      })
      .returning();
    rec = r;
    console.log(`  Interest record: ${rec.id} — ${args.title}`);
  }
  const hasDetail = await db
    .select({ id: interestDetails.id })
    .from(interestDetails)
    .where(eq(interestDetails.recordId, rec.id))
    .limit(1);
  if (hasDetail.length === 0) {
    await db.insert(interestDetails).values({
      recordId: rec.id,
      interestType: args.interestType,
      description: args.description,
      registeredDate: args.date,
    });
  }
  if (args.org) {
    const hasRel = await db
      .select({ id: relationships.id })
      .from(relationships)
      .where(
        and(
          eq(relationships.recordId, rec.id),
          eq(relationships.relationType, "has_interest_in"),
        ),
      )
      .limit(1);
    if (hasRel.length === 0) {
      await db.insert(relationships).values({
        relationType: "has_interest_in",
        sourceEntityId: args.person.id,
        sourceEntityType: "person",
        targetEntityId: args.org.id,
        targetEntityType: "organisation",
        recordId: rec.id,
        sourceId: args.source.id,
        directness: "direct",
        confidenceBand: "medium",
        reviewStatus: "auto_ingested",
        label: args.interestType,
      });
    }
  }
  return rec;
}

async function ensureTravel(args: {
  title: string;
  summary: string;
  person: PersonRow;
  org: OrgRow | null;
  source: SourceRow;
  date: Date;
  amount: string | null;
  destination: string;
  purpose: string;
  cost: string | null;
  sponsor: string;
  travelDates: string;
}) {
  const existing = await db
    .select()
    .from(records)
    .where(
      and(
        eq(records.title, args.title),
        eq(records.personId, args.person.id),
        eq(records.recordType, "travel"),
      ),
    )
    .limit(1);
  let rec = existing[0];
  if (!rec) {
    const [r] = await db
      .insert(records)
      .values({
        title: args.title,
        summary: args.summary,
        recordType: "travel",
        date: args.date,
        amount: args.amount,
        reviewStatus: "auto_ingested",
        directness: "direct",
        confidenceBand: "high",
        sourceId: args.source.id,
        personId: args.person.id,
        organisationId: args.org?.id ?? null,
      })
      .returning();
    rec = r;
    console.log(`  Travel record: ${rec.id} — ${args.title}`);
  }
  const hasDetail = await db
    .select({ id: travelDetails.id })
    .from(travelDetails)
    .where(eq(travelDetails.recordId, rec.id))
    .limit(1);
  if (hasDetail.length === 0) {
    await db.insert(travelDetails).values({
      recordId: rec.id,
      destination: args.destination,
      purpose: args.purpose,
      cost: args.cost,
      sponsor: args.sponsor,
      travelDates: args.travelDates,
    });
  }
  if (args.org) {
    const hasRel = await db
      .select({ id: relationships.id })
      .from(relationships)
      .where(
        and(
          eq(relationships.recordId, rec.id),
          eq(relationships.relationType, "sponsored_travel_for"),
        ),
      )
      .limit(1);
    if (hasRel.length === 0) {
      await db.insert(relationships).values({
        relationType: "sponsored_travel_for",
        sourceEntityId: args.org.id,
        sourceEntityType: "organisation",
        targetEntityId: args.person.id,
        targetEntityType: "person",
        recordId: rec.id,
        sourceId: args.source.id,
        directness: "direct",
        confidenceBand: "high",
        reviewStatus: "auto_ingested",
        label: `Sponsored travel: ${args.destination}`,
      });
    }
  }
  return rec;
}

async function ensureAppgOfficer(args: {
  title: string;
  summary: string;
  person: PersonRow;
  appg: AppgRow;
  source: SourceRow;
  date: Date;
  role: string;
  appointedDate: Date;
}) {
  const existing = await db
    .select()
    .from(records)
    .where(
      and(
        eq(records.title, args.title),
        eq(records.personId, args.person.id),
        eq(records.appgId, args.appg.id),
        eq(records.recordType, "appg_officer"),
      ),
    )
    .limit(1);
  let rec = existing[0];
  if (!rec) {
    const [r] = await db
      .insert(records)
      .values({
        title: args.title,
        summary: args.summary,
        recordType: "appg_officer",
        date: args.date,
        amount: null,
        reviewStatus: "auto_ingested",
        directness: "direct",
        confidenceBand: "high",
        sourceId: args.source.id,
        personId: args.person.id,
        appgId: args.appg.id,
      })
      .returning();
    rec = r;
    console.log(`  APPG officer record: ${rec.id} — ${args.title}`);
  }
  const hasDetail = await db
    .select({ id: appgOfficerDetails.id })
    .from(appgOfficerDetails)
    .where(eq(appgOfficerDetails.recordId, rec.id))
    .limit(1);
  if (hasDetail.length === 0) {
    await db.insert(appgOfficerDetails).values({
      recordId: rec.id,
      role: args.role,
      appointedDate: args.appointedDate,
    });
  }
  const hasRel = await db
    .select({ id: relationships.id })
    .from(relationships)
    .where(
      and(eq(relationships.recordId, rec.id), eq(relationships.relationType, "officer_of")),
    )
    .limit(1);
  if (hasRel.length === 0) {
    await db.insert(relationships).values({
      relationType: "officer_of",
      sourceEntityId: args.person.id,
      sourceEntityType: "person",
      targetEntityId: args.appg.id,
      targetEntityType: "appg",
      recordId: rec.id,
      sourceId: args.source.id,
      directness: "direct",
      confidenceBand: "high",
      reviewStatus: "auto_ingested",
      label: args.role,
    });
  }
  return rec;
}

async function ensureAppgSupport(args: {
  title: string;
  summary: string;
  appg: AppgRow;
  org: OrgRow;
  source: SourceRow;
  date: Date;
  supportType: string;
  value: string | null;
  provider: string;
  disclosedByPerson?: PersonRow | null;
}) {
  const existing = await db
    .select()
    .from(records)
    .where(
      and(
        eq(records.title, args.title),
        eq(records.appgId, args.appg.id),
        eq(records.organisationId, args.org.id),
        eq(records.recordType, "appg_support"),
      ),
    )
    .limit(1);
  let rec = existing[0];
  if (!rec) {
    const [r] = await db
      .insert(records)
      .values({
        title: args.title,
        summary: args.summary,
        recordType: "appg_support",
        date: args.date,
        amount: args.value,
        reviewStatus: "auto_ingested",
        directness: "direct",
        confidenceBand: "high",
        sourceId: args.source.id,
        personId: args.disclosedByPerson?.id ?? null,
        organisationId: args.org.id,
        appgId: args.appg.id,
      })
      .returning();
    rec = r;
    console.log(`  APPG support record: ${rec.id} — ${args.title}`);
  }
  const hasDetail = await db
    .select({ id: appgSupportDetails.id })
    .from(appgSupportDetails)
    .where(eq(appgSupportDetails.recordId, rec.id))
    .limit(1);
  if (hasDetail.length === 0) {
    await db.insert(appgSupportDetails).values({
      recordId: rec.id,
      supportType: args.supportType,
      value: args.value,
      provider: args.provider,
    });
  }
  const hasRel = await db
    .select({ id: relationships.id })
    .from(relationships)
    .where(
      and(eq(relationships.recordId, rec.id), eq(relationships.relationType, "supports_appg")),
    )
    .limit(1);
  if (hasRel.length === 0) {
    await db.insert(relationships).values({
      relationType: "supports_appg",
      sourceEntityId: args.org.id,
      sourceEntityType: "organisation",
      targetEntityId: args.appg.id,
      targetEntityType: "appg",
      recordId: rec.id,
      sourceId: args.source.id,
      directness: "direct",
      confidenceBand: "high",
      reviewStatus: "auto_ingested",
      label: args.supportType,
    });
  }
  return rec;
}

async function seed() {
  console.log("Seeding database (idempotent demo dataset)...\n");

  await ensureWatchlist();

  const srcEc = await ensureSource("Demo: Electoral Commission donations snapshot", {
    sourceType: "electoral_commission",
    url: "https://search.electoralcommission.org.uk/",
    retrievedAt: new Date("2025-01-15T10:00:00Z"),
    excerpt: "Illustrative Electoral Commission-style donation rows for demo MPs.",
    reviewStatus: "auto_ingested",
  });

  const srcRegister = await ensureSource("Demo: Register of Members' Financial Interests", {
    sourceType: "register_of_interests",
    url: "https://publications.parliament.uk/pa/cm/cmregmem.htm",
    retrievedAt: new Date("2024-11-01T12:00:00Z"),
    excerpt: "Synthetic register entries for testing interests and APPG disclosures.",
    reviewStatus: "auto_ingested",
  });

  const srcTravel = await ensureSource("Demo: Parliamentary travel (illustrative)", {
    sourceType: "parliamentary_record",
    url: "https://www.parliament.uk/",
    retrievedAt: new Date("2024-09-01T09:00:00Z"),
    excerpt: "Illustrative overseas travel and hospitality entries.",
    reviewStatus: "auto_ingested",
  });

  const srcAppg = await ensureSource("Demo: APPG register (illustrative)", {
    sourceType: "appg_register",
    url: "https://www.parliament.uk/about/mps-and-lords/members/registered-interests/appg-register/",
    retrievedAt: new Date("2024-10-01T09:00:00Z"),
    excerpt: "Illustrative APPG officer roles and secretariat support.",
    reviewStatus: "auto_ingested",
  });

  /* Optional: one raw row + doc for EC source (first run only) */
  const existingDoc = await db
    .select({ id: sourceDocuments.id })
    .from(sourceDocuments)
    .where(eq(sourceDocuments.sourceId, srcEc.id))
    .limit(1);
  let rawRowId: number | null = null;
  if (existingDoc.length === 0) {
    const [doc] = await db
      .insert(sourceDocuments)
      .values({
        sourceId: srcEc.id,
        filename: "ec-donations-demo.csv",
        mimeType: "text/csv",
        storageUrl: "https://example.com/storage/ec-donations-demo.csv",
      })
      .returning();
    const [raw] = await db
      .insert(sourceRecordsRaw)
      .values({
        sourceId: srcEc.id,
        rawData: JSON.stringify({ note: "demo seed row" }),
        rowIndex: 1,
      })
      .returning();
    rawRowId = raw.id;
    console.log(`  Created source document ${doc.id} and raw row ${raw.id} for EC source`);
  } else {
    const raw = await db
      .select({ id: sourceRecordsRaw.id })
      .from(sourceRecordsRaw)
      .where(eq(sourceRecordsRaw.sourceId, srcEc.id))
      .limit(1);
    rawRowId = raw[0]?.id ?? null;
  }

  const eleanor = await ensurePerson("eleanor-whitfield", {
    name: "Rt Hon Eleanor Whitfield MP",
    party: "Conservative",
    chamber: "House of Commons",
    constituency: "North Wiltshire",
  });

  const marcus = await ensurePerson("marcus-chen", {
    name: "Marcus Chen MP",
    party: "Labour",
    chamber: "House of Commons",
    constituency: "Bristol Central",
  });

  const amelia = await ensurePerson("amelia-grant", {
    name: "Amelia Grant MP",
    party: "Liberal Democrat",
    chamber: "House of Commons",
    constituency: "South Downs East",
  });

  const orgWhitfield = await ensureOrg("whitfield-industrial-holdings", {
    name: "Whitfield Industrial Holdings Ltd",
    orgType: "Private company",
    companiesHouseId: "12345678",
  });

  const orgTrust = await ensureOrg("north-wiltshire-charitable-trust", {
    name: "North Wiltshire Charitable Trust",
    orgType: "Charity",
    companiesHouseId: null,
  });

  const orgCenturion = await ensureOrg("centurion-policy-forum", {
    name: "Centurion Policy Forum Ltd",
    orgType: "Private company",
    companiesHouseId: "22334455",
  });

  const orgSummit = await ensureOrg("summit-travel-hospitality", {
    name: "Summit Travel & Hospitality Group Ltd",
    orgType: "Private company",
    companiesHouseId: "33445566",
  });

  const orgClarity = await ensureOrg("clarity-digital-advocacy", {
    name: "Clarity Digital Advocacy Ltd",
    orgType: "Private company",
    companiesHouseId: "44556677",
  });

  const appgClimate = await ensureAppg("climate-energy-parliamentary", {
    name: "All-Party Parliamentary Group for Climate and Energy",
    purpose: "Discussion of net zero, energy security and climate adaptation.",
    category: "Environment",
  });

  const appgHealth = await ensureAppg("health-social-care-parliamentary", {
    name: "All-Party Parliamentary Group on Health and Social Care",
    purpose: "Health service funding, workforce and social care integration.",
    category: "Health",
  });

  const appgDigital = await ensureAppg("digital-economy-parliamentary", {
    name: "All-Party Parliamentary Group for the Digital Economy",
    purpose: "Tech regulation, digital skills and innovation policy.",
    category: "Technology",
  });

  /* Donations */
  await ensureDonation({
    title: "Donation from Whitfield Industrial Holdings Ltd",
    summary:
      "Monetary donation to Rt Hon Eleanor Whitfield MP from Whitfield Industrial Holdings Ltd (demo).",
    person: eleanor,
    org: orgWhitfield,
    source: srcEc,
    amount: "25000.00",
    date: new Date("2024-12-01"),
    donorName: "Whitfield Industrial Holdings Ltd",
    donorType: "Company",
    rawSourceRowId: rawRowId,
  });

  await ensureDonation({
    title: "Donation from North Wiltshire Charitable Trust",
    summary: "Registered donation from a local charitable trust (demo).",
    person: eleanor,
    org: orgTrust,
    source: srcEc,
    amount: "5000.00",
    date: new Date("2024-08-15"),
    donorName: "North Wiltshire Charitable Trust",
    donorType: "Trust",
  });

  await ensureDonation({
    title: "Donation from Centurion Policy Forum Ltd",
    summary: "Corporate donation to Marcus Chen MP (demo).",
    person: marcus,
    org: orgCenturion,
    source: srcEc,
    amount: "15000.00",
    date: new Date("2024-10-20"),
    donorName: "Centurion Policy Forum Ltd",
    donorType: "Company",
  });

  await ensureDonation({
    title: "Donation from Clarity Digital Advocacy Ltd",
    summary: "Donation to Amelia Grant MP (demo).",
    person: amelia,
    org: orgClarity,
    source: srcEc,
    amount: "8000.00",
    date: new Date("2024-07-01"),
    donorName: "Clarity Digital Advocacy Ltd",
    donorType: "Company",
  });

  /* Interests */
  await ensureInterest({
    title: "Registered interest: advisory role with Whitfield Industrial Holdings Ltd",
    summary: "Advisory / professional connection disclosed on the register (demo).",
    person: eleanor,
    org: orgWhitfield,
    source: srcRegister,
    date: new Date("2023-06-01"),
    interestType: "Employment",
    description:
      "Occasional advisory capacity; fees donated to local charity (illustrative demo text).",
  });

  await ensureInterest({
    title: "Registered interest: unpaid trustee, North Wiltshire Charitable Trust",
    summary: "Unpaid charitable role in constituency (demo).",
    person: eleanor,
    org: orgTrust,
    source: srcRegister,
    date: new Date("2022-01-10"),
    interestType: "Voluntary role",
    description: "Trustee — no remuneration.",
  });

  await ensureInterest({
    title: "Registered interest: shareholding in Centurion Policy Forum Ltd",
    summary: "Shareholding below reporting threshold in demo scenario.",
    person: marcus,
    org: orgCenturion,
    source: srcRegister,
    date: new Date("2021-03-01"),
    interestType: "Shareholding",
    description: "Minority shareholding; no board role (demo).",
  });

  await ensureInterest({
    title: "Registered interest: speaking fees from Clarity Digital Advocacy Ltd",
    summary: "Occasional paid speaking (demo).",
    person: amelia,
    org: orgClarity,
    source: srcRegister,
    date: new Date("2024-02-14"),
    interestType: "Remunerated employment / honoraria",
    description: "Two speaking engagements, fees declared on register.",
  });

  /* Travel */
  await ensureTravel({
    title: "Overseas visit: Berlin (climate policy)",
    summary: "Study visit on energy transition (demo).",
    person: eleanor,
    org: orgSummit,
    source: srcTravel,
    date: new Date("2024-03-18"),
    amount: "1240.00",
    destination: "Berlin, Germany",
    purpose: "Meetings with regional energy agencies and MPs (illustrative).",
    cost: "1240.00",
    sponsor: "Summit Travel & Hospitality Group Ltd",
    travelDates: "18–22 March 2024",
  });

  await ensureTravel({
    title: "Overseas visit: New York (tech summit)",
    summary: "Conference travel sponsored by host organisation (demo).",
    person: marcus,
    org: orgClarity,
    source: srcTravel,
    date: new Date("2024-05-06"),
    amount: "3200.00",
    destination: "New York, USA",
    purpose: "Digital economy and AI governance conference.",
    cost: "3200.00",
    sponsor: "Clarity Digital Advocacy Ltd",
    travelDates: "6–9 May 2024",
  });

  await ensureTravel({
    title: "UK visit: Edinburgh (health roundtable)",
    summary: "Domestic travel and accommodation (demo).",
    person: amelia,
    org: null,
    source: srcTravel,
    date: new Date("2024-09-12"),
    amount: "450.00",
    destination: "Edinburgh, UK",
    purpose: "Cross-party health policy roundtable.",
    cost: "450.00",
    sponsor: "All-Party Parliamentary Group on Health and Social Care",
    travelDates: "12 September 2024",
  });

  /* APPG officers */
  await ensureAppgOfficer({
    title: `APPG officer: Chair, ${appgClimate.name}`,
    summary: "Registered as Chair of the Climate and Energy APPG (demo).",
    person: eleanor,
    appg: appgClimate,
    source: srcAppg,
    date: new Date("2023-11-01"),
    role: "Chair",
    appointedDate: new Date("2023-11-01"),
  });

  await ensureAppgOfficer({
    title: `APPG officer: Vice-Chair, ${appgHealth.name}`,
    summary: "Vice-Chair of Health and Social Care APPG (demo).",
    person: marcus,
    appg: appgHealth,
    source: srcAppg,
    date: new Date("2024-01-15"),
    role: "Vice-Chair",
    appointedDate: new Date("2024-01-15"),
  });

  await ensureAppgOfficer({
    title: `APPG officer: Secretary, ${appgDigital.name}`,
    summary: "Secretary of Digital Economy APPG (demo).",
    person: amelia,
    appg: appgDigital,
    source: srcAppg,
    date: new Date("2022-09-01"),
    role: "Secretary",
    appointedDate: new Date("2022-09-01"),
  });

  /* APPG secretariat / support */
  await ensureAppgSupport({
    title: `APPG support: secretariat, ${appgDigital.name}`,
    summary: "Registered secretariat and research support from Clarity Digital (demo).",
    appg: appgDigital,
    org: orgClarity,
    source: srcAppg,
    date: new Date("2024-04-01"),
    supportType: "Secretariat and research",
    value: "12000.00",
    provider: "Clarity Digital Advocacy Ltd",
    disclosedByPerson: amelia,
  });

  await ensureAppgSupport({
    title: `APPG support: events sponsorship, ${appgClimate.name}`,
    summary: "Sponsorship of APPG roundtable events (demo).",
    appg: appgClimate,
    org: orgCenturion,
    source: srcAppg,
    date: new Date("2024-06-01"),
    supportType: "Event sponsorship",
    value: "6000.00",
    provider: "Centurion Policy Forum Ltd",
    disclosedByPerson: eleanor,
  });

  const firstEcRecord = await db
    .select()
    .from(records)
    .where(
      and(
        eq(records.personId, eleanor.id),
        eq(records.organisationId, orgWhitfield.id),
        eq(records.recordType, "donation"),
      ),
    )
    .limit(1);

  console.log("\nSeed complete. Demo dataset includes donations, interests, travel, APPG officers/support.");
  console.log("\nTry:");
  console.log("  /person/eleanor-whitfield");
  console.log("  /person/marcus-chen");
  console.log("  /person/amelia-grant");
  console.log("  /appg/climate-energy-parliamentary");
  if (firstEcRecord[0]) console.log(`  /records/${firstEcRecord[0].id}`);

  await pool.end();
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
