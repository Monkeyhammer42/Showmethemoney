/**
 * SEED_PROFILE=stress — exhaustive fixtures: 5-hop graph chain, all record types,
 * extra source types, entity_links, messy raw rows, optional bad duplicates (SEED_STRESS_BAD_DUPES=1).
 */
import { db } from "@workspace/db";
import {
  sources,
  sourceDocuments,
  sourceRecordsRaw,
  people,
  organisations,
  appgs,
  records,
  donationDetails,
  interestDetails,
  travelDetails,
  appgOfficerDetails,
  appgSupportDetails,
  councils,
  committees,
  committeeMemberships,
  planningApplications,
  entityLinks,
  personLinkSuggestions,
  governmentContracts,
  chOfficers,
  chPersonMatches,
} from "@workspace/db/schema";
import { and, eq, isNull } from "drizzle-orm";

type PersonRow = typeof people.$inferSelect;
type OrgRow = typeof organisations.$inferSelect;
type SourceRow = typeof sources.$inferSelect;
type AppgRow = typeof appgs.$inferSelect;

/** Stable raw ingestion rows — UI/API show snippet via `records.raw_source_row_id` → `source_records_raw.raw_data`. */
async function ensureRawRow(
  source: SourceRow,
  rowIndex: number,
  rawData: unknown,
): Promise<number> {
  const existing = await db
    .select({ id: sourceRecordsRaw.id })
    .from(sourceRecordsRaw)
    .where(and(eq(sourceRecordsRaw.sourceId, source.id), eq(sourceRecordsRaw.rowIndex, rowIndex)))
    .limit(1);
  if (existing[0]) return existing[0].id;

  const payload = typeof rawData === "string" ? rawData : JSON.stringify(rawData);

  const [raw] = await db
    .insert(sourceRecordsRaw)
    .values({
      sourceId: source.id,
      rawData: payload,
      rowIndex,
    } as any)
    .returning();
  console.log(`  [stress] raw row ${raw.id} (source=${source.id} rowIndex=${rowIndex})`);
  return raw.id;
}

async function linkRecordRaw(recordId: number, rawId: number | null | undefined) {
  if (!rawId) return;
  await db
    .update(records)
    .set({ rawSourceRowId: rawId })
    .where(and(eq(records.id, recordId), isNull(records.rawSourceRowId)));
}

async function ensureSource(
  name: string,
  values: Omit<typeof sources.$inferInsert, "name">,
): Promise<SourceRow> {
  const found = await db.select().from(sources).where(eq(sources.name, name)).limit(1);
  if (found[0]) return found[0];
  const [s] = await db.insert(sources).values({ name, ...values }).returning();
  console.log(`  [stress] Created source: ${s.id} (${name})`);
  return s;
}

async function ensurePerson(
  slug: string,
  values: Omit<typeof people.$inferInsert, "slug">,
): Promise<PersonRow> {
  const found = await db.select().from(people).where(eq(people.slug, slug)).limit(1);
  if (found[0]) return found[0];
  const [p] = await db.insert(people).values({ slug, ...values }).returning();
  console.log(`  [stress] Created person: ${p.id} (${p.name})`);
  return p;
}

async function ensureOrg(
  slug: string,
  values: Omit<typeof organisations.$inferInsert, "slug">,
): Promise<OrgRow> {
  const found = await db.select().from(organisations).where(eq(organisations.slug, slug)).limit(1);
  if (found[0]) return found[0];
  const [o] = await db.insert(organisations).values({ slug, ...values }).returning();
  console.log(`  [stress] Created organisation: ${o.id} (${o.name})`);
  return o;
}

async function ensureAppg(
  slug: string,
  values: Omit<typeof appgs.$inferInsert, "slug">,
): Promise<AppgRow> {
  const found = await db.select().from(appgs).where(eq(appgs.slug, slug)).limit(1);
  if (found[0]) return found[0];
  const [a] = await db.insert(appgs).values({ slug, ...values }).returning();
  console.log(`  [stress] Created APPG: ${a.id} (${a.name})`);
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
  ecRef?: string | null;
  rawSourceRowId?: number | null;
}) {
  const existing = await db
    .select()
    .from(records)
    .where(and(eq(records.title, args.title), eq(records.recordType, "donation")))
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
    await linkRecordRaw(existing[0].id, args.rawSourceRowId);
    console.log(`  [stress] Donation record (existing): ${existing[0].id}`);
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
      ecRef: args.ecRef ?? null,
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
  console.log(`  [stress] Donation record: ${rec.id}`);
  return rec;
}

async function ensureInterest(args: {
  title: string;
  summary: string;
  person: PersonRow;
  org: OrgRow;
  source: SourceRow;
  date: Date;
  interestType: string;
  description: string;
  rawSourceRowId?: number | null;
}) {
  const existing = await db
    .select()
    .from(records)
    .where(and(eq(records.title, args.title), eq(records.recordType, "interest")))
    .limit(1);
  if (existing[0]) {
    const hasDetail = await db
      .select({ id: interestDetails.id })
      .from(interestDetails)
      .where(eq(interestDetails.recordId, existing[0].id))
      .limit(1);
    if (hasDetail.length === 0) {
      await db.insert(interestDetails).values({
        recordId: existing[0].id,
        interestType: args.interestType,
        description: args.description,
        registeredDate: args.date,
      });
    }
    await linkRecordRaw(existing[0].id, args.rawSourceRowId);
    console.log(`  [stress] Interest record (existing): ${existing[0].id}`);
    return existing[0];
  }
  const [rec] = await db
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
      rawSourceRowId: args.rawSourceRowId ?? null,
      personId: args.person.id,
      organisationId: args.org.id,
    })
    .returning();
  await db.insert(interestDetails).values({
    recordId: rec.id,
    interestType: args.interestType,
    description: args.description,
    registeredDate: args.date,
  });
  console.log(`  [stress] Interest record: ${rec.id}`);
  return rec;
}

async function ensureTravel(args: {
  title: string;
  summary: string;
  person: PersonRow;
  org: OrgRow;
  source: SourceRow;
  date: Date;
  amount: string;
  destination: string;
  purpose: string;
  cost: string;
  sponsor: string;
  travelDates: string;
  rawSourceRowId?: number | null;
}) {
  const existing = await db
    .select()
    .from(records)
    .where(and(eq(records.title, args.title), eq(records.recordType, "travel")))
    .limit(1);
  if (existing[0]) {
    const hasDetail = await db
      .select({ id: travelDetails.id })
      .from(travelDetails)
      .where(eq(travelDetails.recordId, existing[0].id))
      .limit(1);
    if (hasDetail.length === 0) {
      await db.insert(travelDetails).values({
        recordId: existing[0].id,
        destination: args.destination,
        purpose: args.purpose,
        cost: args.cost,
        sponsor: args.sponsor,
        travelDates: args.travelDates,
      });
    }
    await linkRecordRaw(existing[0].id, args.rawSourceRowId);
    console.log(`  [stress] Travel record (existing): ${existing[0].id}`);
    return existing[0];
  }
  const [rec] = await db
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
      rawSourceRowId: args.rawSourceRowId ?? null,
      personId: args.person.id,
      organisationId: args.org.id,
    })
    .returning();
  await db.insert(travelDetails).values({
    recordId: rec.id,
    destination: args.destination,
    purpose: args.purpose,
    cost: args.cost,
    sponsor: args.sponsor,
    travelDates: args.travelDates,
  });
  console.log(`  [stress] Travel record: ${rec.id}`);
  return rec;
}

export type SeedStressOpts = {
  srcEc: SourceRow;
  srcRegister: SourceRow;
  srcTravel: SourceRow;
  srcAppg: SourceRow;
  eleanor: PersonRow;
  orgWhitfield: OrgRow;
};

export async function seedStressExhaustive(opts: SeedStressOpts): Promise<void> {
  const { srcEc, srcRegister, srcTravel, srcAppg, eleanor, orgWhitfield } = opts;
  const badDupes = process.env.SEED_STRESS_BAD_DUPES === "1" || process.env.SEED_STRESS_BAD_DUPES === "true";

  console.log("\n[stress] Seeding exhaustive stress fixtures...\n");

  const srcCh = await ensureSource("Stress: Companies House snapshot", {
    sourceType: "companies_house",
    url: "https://example.com/ch-stress",
    retrievedAt: new Date("2025-01-01T12:00:00Z"),
    excerpt: "Synthetic CH stress source.",
    reviewStatus: "auto_ingested",
  });
  const srcLobby = await ensureSource("Stress: Lobbying register extract", {
    sourceType: "lobbying_register",
    url: "https://example.com/lobby-stress",
    retrievedAt: new Date("2025-02-01T12:00:00Z"),
    excerpt: "Synthetic lobbying stress source.",
    reviewStatus: "auto_ingested",
  });
  const srcOther = await ensureSource("Stress: Other provenance bucket", {
    sourceType: "other",
    url: "https://example.com/other-stress",
    retrievedAt: new Date("2025-03-01T12:00:00Z"),
    excerpt: "Catch-all other source for matrix coverage.",
    reviewStatus: "unreviewed",
  });
  const srcManual = await ensureSource("Stress: Manual council entry", {
    sourceType: "manual_entry",
    url: "https://example.com/manual-stress",
    retrievedAt: new Date("2025-04-01T12:00:00Z"),
    excerpt: "Manual local register / committee stress.",
    reviewStatus: "auto_ingested",
  });

  /* Lobbying: orphan raw line (no canonical record — parser / QA edge) */
  const messyLobby = {
    RegulatedEntity: "  Acme ",
    "donation amount": "£1,234.56",
    Ec_Ref: "STRESS-RAW-001",
    extra: { nested: true, Note: "noise" },
  };
  const existingLobbyDoc = await db
    .select({ id: sourceDocuments.id })
    .from(sourceDocuments)
    .where(eq(sourceDocuments.sourceId, srcLobby.id))
    .limit(1);
  if (existingLobbyDoc.length === 0) {
    await db.insert(sourceDocuments).values({
      sourceId: srcLobby.id,
      filename: "lobby-messy.ndjson",
      mimeType: "application/x-ndjson",
      storageUrl: "https://example.com/storage/lobby-messy.ndjson",
    });
  }
  await ensureRawRow(srcLobby, 9001, messyLobby);

  /* --- 5-hop chain: P0→O0→P1→O1→P2→O2 --- */
  const p0 = await ensurePerson("stress-hop-person-0", {
    name: "Stress Hop Person 0",
    party: "Labour",
    chamber: "House of Commons",
    constituency: "Hoptown North",
  });
  const o0 = await ensureOrg("stress-hop-org-0", {
    name: "Stress Hop Org 0 Ltd",
    orgType: "Private company",
    sector: "Finance",
    companiesHouseId: "STRESS01",
  });
  const p1 = await ensurePerson("stress-hop-person-1", {
    name: "Stress Hop Person 1",
    party: "Conservative",
    chamber: "House of Commons",
    constituency: "Hoptown South",
  });
  const o1 = await ensureOrg("stress-hop-org-1", {
    name: "Stress Hop Org 1 Ltd",
    orgType: "Private company",
    sector: "Energy",
    companiesHouseId: "STRESS02",
  });
  const p2 = await ensurePerson("stress-hop-person-2", {
    name: "Stress Hop Person 2",
    party: "Liberal Democrat",
    chamber: "House of Commons",
    constituency: "Hoptown East",
  });
  const o2 = await ensureOrg("stress-hop-org-2", {
    name: "Stress Hop Org 2 Ltd",
    orgType: "Private company",
    sector: "Transport",
    companiesHouseId: "STRESS03",
  });

  /* Raw `source_records_raw` rows — mixed formats (EC-normalised keys, CSV-like string, nested JSON, pretty-print). */
  const rawEcHopD0 = await ensureRawRow(srcEc, 9101, {
    regulatedentityname: "Stress Hop Org 0 Ltd",
    valuereceived: "100.01",
    ecferref: "STRESS-HOP-D0",
    receiveddate: "2024-04-01",
    notes: "stress: unicode £ € and  extra  spaces",
  });
  const rawEcHopD1 = await ensureRawRow(
    srcEc,
    9102,
    JSON.stringify(
      {
        format: "csv_line",
        line: 'Donor,DonorName,Amount,ECREF\nCompany,"Stress Hop Org 0 Ltd",100.02,STRESS-HOP-D1',
      },
      null,
      2,
    ),
  );
  const rawEcHopD2 = await ensureRawRow(srcEc, 9103, {
    DONOR: "Stress Hop Org 1 Ltd",
    Amount: "100.03",
    ECREF: "STRESS-HOP-D2",
    ambiguous_fields: ["first", "second"],
    nested: { inner: 1 },
  });
  const rawEcDual = await ensureRawRow(srcEc, 9104, {
    ec_ref: "STRESS-DUAL-001",
    value: "777.77",
    donor: "Whitfield Industrial Holdings Ltd",
    recipient: "Stress Hop Person 0",
    stress: "dual-flow",
  });
  const rawRegisterInterest = await ensureRawRow(srcRegister, 9101, {
    Category: "Category 2",
    "Details of Interest": "MULTI\nLINE\nregister  text",
    Member: "Stress Hop Person 1",
    "Source row": "stress_register_v1",
  });
  const rawTravelHop = await ensureRawRow(srcTravel, 9101, {
    destination: "Geneva, CH",
    cost_gbp: "500.00",
    sponsor: "Stress Hop Org 2 Ltd",
    travel_dates: "5–6 Apr 2024",
    _parser: "stress_travel_nested",
  });
  const rawAppgOff = await ensureRawRow(srcAppg, 9201, {
    appg_name: "Stress APPG Matrix",
    Role: "  Treasurer  ",
    "Member (MP)": "Stress APPG MP",
    notes: "whitespace + <html> not real html",
  });
  const rawAppgSup = await ensureRawRow(srcAppg, 9202, {
    Provider: "Stress APPG Supporter Ltd",
    SupportType: "Research",
    AnnualValue: "2500.00",
  });

  await ensureDonation({
    title: "Stress hop D0: P0 receives from O0",
    summary: "Chain edge 1: person→org (recipient view).",
    person: p0,
    org: o0,
    source: srcEc,
    amount: "100.01",
    date: new Date("2024-04-01"),
    donorName: o0.name,
    donorType: "Company",
    ecRef: "STRESS-HOP-D0",
    rawSourceRowId: rawEcHopD0,
  });
  await ensureDonation({
    title: "Stress hop D1: O0 donates to P1",
    summary: "Chain edge 2: org→person.",
    person: p1,
    org: o0,
    source: srcEc,
    amount: "100.02",
    date: new Date("2024-04-02"),
    donorName: o0.name,
    donorType: "Company",
    ecRef: "STRESS-HOP-D1",
    rawSourceRowId: rawEcHopD1,
  });
  await ensureInterest({
    title: "Stress hop I1: P1 interest in O1",
    summary: "Chain edge 3: person→org interest.",
    person: p1,
    org: o1,
    source: srcRegister,
    date: new Date("2024-04-03"),
    interestType: "Advisory",
    description: "Synthetic stress interest.",
    rawSourceRowId: rawRegisterInterest,
  });
  await ensureDonation({
    title: "Stress hop D2: O1 donates to P2",
    summary: "Chain edge 4: org→person.",
    person: p2,
    org: o1,
    source: srcEc,
    amount: "100.03",
    date: new Date("2024-04-04"),
    donorName: o1.name,
    donorType: "Company",
    ecRef: "STRESS-HOP-D2",
    rawSourceRowId: rawEcHopD2,
  });
  await ensureTravel({
    title: "Stress hop T2: P2 travel sponsored by O2",
    summary: "Chain edge 5: person→org travel.",
    person: p2,
    org: o2,
    source: srcTravel,
    date: new Date("2024-04-05"),
    amount: "500.00",
    destination: "Geneva, CH",
    purpose: "Stress hop terminus",
    cost: "500.00",
    sponsor: o2.name,
    travelDates: "5–6 Apr 2024",
    rawSourceRowId: rawTravelHop,
  });

  /* APPG officer + support (reuse stress APPG) */
  const appgStress = await ensureAppg("stress-appg-matrix", {
    name: "Stress APPG Matrix",
    purpose: "Coverage for APPG rows.",
    category: "Demonstration",
  });
  const pAppg = await ensurePerson("stress-appg-mp", {
    name: "Stress APPG MP",
    party: "Green Party",
    chamber: "House of Commons",
    constituency: "Matrix Vale",
  });
  const orgAppgSup = await ensureOrg("stress-appg-supporter-ltd", {
    name: "Stress APPG Supporter Ltd",
    orgType: "Private company",
    sector: "Consulting",
    companiesHouseId: "STRESS04",
  });

  let recOff = (
    await db
      .select()
      .from(records)
      .where(and(eq(records.title, "Stress APPG officer (matrix)"), eq(records.recordType, "appg_officer")))
      .limit(1)
  )[0];
  if (!recOff) {
    const [inserted] = await db
      .insert(records)
      .values({
        title: "Stress APPG officer (matrix)",
        summary: "appg_officer record type coverage.",
        recordType: "appg_officer",
        date: new Date("2024-05-01"),
        reviewStatus: "auto_ingested",
        directness: "direct",
        confidenceBand: "high",
        sourceId: srcAppg.id,
        rawSourceRowId: rawAppgOff,
        personId: pAppg.id,
        appgId: appgStress.id,
      })
      .returning();
    recOff = inserted;
    await db.insert(appgOfficerDetails).values({
      recordId: recOff.id,
      role: "Treasurer",
      appointedDate: new Date("2024-05-01"),
    });
    console.log(`  [stress] appg_officer record: ${recOff.id}`);
  } else {
    const hasDet = await db
      .select({ id: appgOfficerDetails.id })
      .from(appgOfficerDetails)
      .where(eq(appgOfficerDetails.recordId, recOff.id))
      .limit(1);
    if (hasDet.length === 0) {
      await db.insert(appgOfficerDetails).values({
        recordId: recOff.id,
        role: "Treasurer",
        appointedDate: new Date("2024-05-01"),
      });
    }
    await linkRecordRaw(recOff.id, rawAppgOff);
    console.log(`  [stress] appg_officer record (existing): ${recOff.id}`);
  }

  let recSup = (
    await db
      .select()
      .from(records)
      .where(and(eq(records.title, "Stress APPG support (matrix)"), eq(records.recordType, "appg_support")))
      .limit(1)
  )[0];
  if (!recSup) {
    const [inserted] = await db
      .insert(records)
      .values({
        title: "Stress APPG support (matrix)",
        summary: "appg_support record type coverage.",
        recordType: "appg_support",
        date: new Date("2024-05-02"),
        amount: "2500.00",
        reviewStatus: "auto_ingested",
        directness: "direct",
        confidenceBand: "high",
        sourceId: srcAppg.id,
        rawSourceRowId: rawAppgSup,
        personId: pAppg.id,
        organisationId: orgAppgSup.id,
        appgId: appgStress.id,
      })
      .returning();
    recSup = inserted;
    await db.insert(appgSupportDetails).values({
      recordId: recSup.id,
      supportType: "Research",
      value: "2500.00",
      provider: orgAppgSup.name,
    });
    console.log(`  [stress] appg_support record: ${recSup.id}`);
  } else {
    const hasDet = await db
      .select({ id: appgSupportDetails.id })
      .from(appgSupportDetails)
      .where(eq(appgSupportDetails.recordId, recSup.id))
      .limit(1);
    if (hasDet.length === 0) {
      await db.insert(appgSupportDetails).values({
        recordId: recSup.id,
        supportType: "Research",
        value: "2500.00",
        provider: orgAppgSup.name,
      });
    }
    await linkRecordRaw(recSup.id, rawAppgSup);
    console.log(`  [stress] appg_support record (existing): ${recSup.id}`);
  }

  /* Riversdale council / planning / committee (local-demo already seeded) */
  const river = await db.select().from(councils).where(eq(councils.slug, "riversdale")).limit(1);
  const councilRow = river[0];
  if (councilRow) {
    const rawManualPlan = await ensureRawRow(
      srcManual,
      9109,
      "REFERENCE,APPLICANT,TITLE\nRV/2024/0892,Whitfield,Warehouse extension\n# stress csv fragment",
    );
    const rawManualCom = await ensureRawRow(srcManual, 9110, {
      committee_slug: "planning",
      role: "member",
      person: "Eleanor Whitfield",
      stress: "json_object",
    });
    const rawManualLocal = await ensureRawRow(srcManual, 9111, {
      gift_type: "Hospitality",
      value_gbp: "120",
      council: "riversdale",
      source_file: "gifts.csv",
    });

    const planRows = await db
      .select()
      .from(planningApplications)
      .where(
        and(eq(planningApplications.councilId, councilRow.id), eq(planningApplications.reference, "RV/2024/0892")),
      )
      .limit(1);
    const planningRow = planRows[0];
    const commRows = await db
      .select()
      .from(committees)
      .where(and(eq(committees.councilId, councilRow.id), eq(committees.slug, "planning")))
      .limit(1);
    const committeeRow = commRows[0];

    if (planningRow) {
      const planRec = await db
        .select({ id: records.id })
        .from(records)
        .where(
          and(eq(records.title, "Stress planning_application record"), eq(records.recordType, "planning_application")),
        )
        .limit(1);
      if (!planRec[0]) {
        const [rPlan] = await db
          .insert(records)
          .values({
            title: "Stress planning_application record",
            summary: "record_type planning_application",
            recordType: "planning_application",
            date: new Date("2024-06-01"),
            reviewStatus: "auto_ingested",
            directness: "direct",
            confidenceBand: "medium",
            sourceId: srcManual.id,
            rawSourceRowId: rawManualPlan,
            councilId: councilRow.id,
            planningApplicationId: planningRow.id,
            organisationId: orgWhitfield.id,
          })
          .returning();
        console.log(`  [stress] planning_application record: ${rPlan.id}`);
      } else {
        await linkRecordRaw(planRec[0].id, rawManualPlan);
        console.log(`  [stress] planning_application record (existing): ${planRec[0].id}`);
      }
    }

    if (committeeRow && eleanor) {
      const cm = await db
        .select()
        .from(committeeMemberships)
        .where(
          and(
            eq(committeeMemberships.committeeId, committeeRow.id),
            eq(committeeMemberships.personId, eleanor.id),
          ),
        )
        .limit(1);
      if (cm[0]) {
        const comRec = await db
          .select({ id: records.id })
          .from(records)
          .where(
            and(
              eq(records.title, "Stress committee_membership record"),
              eq(records.recordType, "committee_membership"),
            ),
          )
          .limit(1);
        if (!comRec[0]) {
          const [rCom] = await db
            .insert(records)
            .values({
              title: "Stress committee_membership record",
              summary: "record_type committee_membership",
              recordType: "committee_membership",
              date: new Date("2024-06-02"),
              reviewStatus: "auto_ingested",
              directness: "direct",
              confidenceBand: "high",
              sourceId: srcManual.id,
              rawSourceRowId: rawManualCom,
              councilId: councilRow.id,
              committeeId: committeeRow.id,
              personId: eleanor.id,
            })
            .returning();
          console.log(`  [stress] committee_membership record: ${rCom.id}`);
        } else {
          await linkRecordRaw(comRec[0].id, rawManualCom);
          console.log(`  [stress] committee_membership record (existing): ${comRec[0].id}`);
        }
      }
    }

    const localRec = await db
      .select({ id: records.id })
      .from(records)
      .where(and(eq(records.title, "Stress local_register_entry"), eq(records.recordType, "local_register_entry")))
      .limit(1);
    if (!localRec[0]) {
      const [rLocal] = await db
        .insert(records)
        .values({
          title: "Stress local_register_entry",
          summary: "record_type local_register_entry — gifts/hospitality style line.",
          recordType: "local_register_entry",
          date: new Date("2024-06-03"),
          amount: "120.00",
          reviewStatus: "auto_ingested",
          directness: "inferred",
          confidenceBand: "low",
          sourceId: srcManual.id,
          rawSourceRowId: rawManualLocal,
          councilId: councilRow.id,
          personId: eleanor.id,
        })
        .returning();
      console.log(`  [stress] local_register_entry record: ${rLocal.id}`);
    } else {
      await linkRecordRaw(localRec[0].id, rawManualLocal);
      console.log(`  [stress] local_register_entry record (existing): ${localRec[0].id}`);
    }
  } else {
    console.log("  [stress] Skip local record types: riversdale council not found (run local-demo first).");
  }

  /* CH officer snapshot + match */
  const cn = orgWhitfield.companiesHouseId ?? "12345678";
  const rawChOfficer = await ensureRawRow(srcCh, 9101, {
    company_number: cn,
    officers: [
      {
        name: eleanor.name,
        officer_role: "director",
        ch_officer_id: "stress-officer-1",
      },
    ],
    stress: "companies_house_json_fragment",
  });

  let chOff = (
    await db
      .select()
      .from(chOfficers)
      .where(and(eq(chOfficers.companyNumber, cn), eq(chOfficers.chOfficerId, "stress-officer-1")))
      .limit(1)
  )[0];
  if (!chOff) {
    const [inserted] = await db
      .insert(chOfficers)
      .values({
        companyNumber: cn,
        chOfficerId: "stress-officer-1",
        name: eleanor.name,
        officerRole: "director",
        appointedOn: "2020-01-15",
      })
      .returning();
    chOff = inserted;
    console.log("  [stress] ch_officers row");
  }

  const existingChSnap = await db
    .select({ id: records.id })
    .from(records)
    .where(and(eq(records.title, "Stress CH officer snapshot"), eq(records.recordType, "ch_officer_snapshot")))
    .limit(1);
  let rChSnap: { id: number };
  if (existingChSnap[0]) {
    rChSnap = { id: existingChSnap[0].id };
    console.log(`  [stress] ch_officer_snapshot record (existing): ${rChSnap.id}`);
  } else {
    const [inserted] = await db
      .insert(records)
      .values({
        title: "Stress CH officer snapshot",
        summary: "record_type ch_officer_snapshot",
        date: new Date("2024-07-01"),
        reviewStatus: "auto_ingested",
        directness: "direct",
        confidenceBand: "medium",
        sourceId: srcCh.id,
        rawSourceRowId: rawChOfficer,
        personId: eleanor.id,
        organisationId: orgWhitfield.id,
        recordType: "ch_officer_snapshot",
      })
      .returning();
    rChSnap = inserted;
    console.log(`  [stress] ch_officer_snapshot record: ${rChSnap.id}`);
  }
  await linkRecordRaw(rChSnap.id, rawChOfficer);

  const existingMatch = await db
    .select({ id: chPersonMatches.id })
    .from(chPersonMatches)
    .where(and(eq(chPersonMatches.chOfficerId, chOff.id), eq(chPersonMatches.personId, eleanor.id)))
    .limit(1);
  if (existingMatch.length === 0) {
    await db.insert(chPersonMatches).values({
      chOfficerId: chOff.id,
      chPscIndividualId: null,
      personId: eleanor.id,
      organisationId: null,
      matchScore: "0.9500",
      matchMethod: "stress_seed_name_match",
      reviewStatus: "unreviewed",
      sourceId: srcCh.id,
    });
    console.log("  [stress] ch_person_matches row");
  }

  /* Government contract (org receives spend) */
  const existingGc = await db
    .select({ id: governmentContracts.id })
    .from(governmentContracts)
    .where(eq(governmentContracts.title, "Stress framework agreement"))
    .limit(1);
  if (!existingGc[0]) {
    await db.insert(governmentContracts).values({
      title: "Stress framework agreement",
      value: "500000.00",
      organisationId: orgWhitfield.id,
      awardingBody: "Stress Borough Council",
      awardDate: new Date("2023-11-01"),
      sourceId: srcOther.id,
      sourceUrl: "https://example.com/contracts/stress-1",
    });
    console.log("  [stress] government_contracts row");
  } else {
    console.log(`  [stress] government_contracts row (existing): ${existingGc[0].id}`);
  }

  /* Dual-flow: org receives contract + donates to MP; MP already has many donations */
  await ensureDonation({
    title: "Stress dual-flow: Whitfield donates to stress dual MP",
    summary: "Org with contract also donates (flow narrative).",
    person: p0,
    org: orgWhitfield,
    source: srcEc,
    amount: "777.77",
    date: new Date("2024-08-01"),
    donorName: orgWhitfield.name,
    donorType: "Company",
    ecRef: "STRESS-DUAL-001",
    rawSourceRowId: rawEcDual,
  });

  /* Entity links (cross-source) */
  const existingLink = await db
    .select({ id: entityLinks.id })
    .from(entityLinks)
    .where(
      and(
        eq(entityLinks.fromEntityType, "organisation"),
        eq(entityLinks.fromEntityId, o0.id),
        eq(entityLinks.toEntityType, "organisation"),
        eq(entityLinks.toEntityId, o1.id),
      ),
    )
    .limit(1);
  if (existingLink.length === 0) {
    await db.insert(entityLinks).values({
      fromEntityType: "organisation",
      fromEntityId: o0.id,
      toEntityType: "organisation",
      toEntityId: o1.id,
      linkType: "associated_with",
      confidenceBand: "low",
      reviewStatus: "unreviewed",
      sourceRecordId: rChSnap.id,
      sourceId: srcOther.id,
      label: "Stress cross-link O0–O1",
    });
    console.log("  [stress] entity_links row (org-org)");
  }

  /* Person link suggestion */
  const existingPls = await db
    .select({ id: personLinkSuggestions.id })
    .from(personLinkSuggestions)
    .where(
      and(eq(personLinkSuggestions.personIdA, p0.id), eq(personLinkSuggestions.personIdB, p1.id)),
    )
    .limit(1);
  if (existingPls.length === 0) {
    await db.insert(personLinkSuggestions).values({
      personIdA: p0.id,
      personIdB: p1.id,
      reason: "Stress seed: same committee / hop chain co-occurrence (synthetic).",
      confidenceBand: "low",
      reviewStatus: "unreviewed",
      sourceId: srcOther.id,
    });
    console.log("  [stress] person_link_suggestions row");
  }

  /* Optional: verification-breaking duplicate groups (idempotent: only if none exist yet) */
  if (badDupes) {
    const dupTitle = "STRESS BAD DUPLICATE ROW";
    const dupExisting = await db
      .select({ id: records.id })
      .from(records)
      .where(and(eq(records.title, dupTitle), eq(records.recordType, "donation")))
      .limit(3);
    if (dupExisting.length > 0) {
      console.log(`  [stress] BAD DUPE rows already present (${dupExisting.length}), skipping`);
    } else {
    const dupAmount = "1.00";
    const dupDate = new Date("2020-01-01");
    for (let i = 0; i < 2; i++) {
      const [rec] = await db
        .insert(records)
        .values({
          title: dupTitle,
          summary: `Intentional duplicate ${i + 1} for local dedupe testing`,
          recordType: "donation",
          date: dupDate,
          amount: dupAmount,
          reviewStatus: "auto_ingested",
          directness: "direct",
          confidenceBand: "high",
          sourceId: srcEc.id,
          personId: pAppg.id,
          organisationId: orgAppgSup.id,
          ecRef: null,
        })
        .returning();
      await db.insert(donationDetails).values({
        recordId: rec.id,
        donorName: orgAppgSup.name,
        donorType: "Company",
        amount: dupAmount,
        receivedDate: dupDate,
        acceptedDate: dupDate,
      });
      console.log(`  [stress] BAD DUPE donation record ${rec.id} (validate:data will fail)`);
    }
    }
  }

  console.log("\n[stress] Exhaustive stress fixtures done.\n");
}
