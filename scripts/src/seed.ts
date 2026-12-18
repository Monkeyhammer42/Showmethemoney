import { db, pool } from "@workspace/db";
import { seedStressExhaustive } from "./seed-stress-exhaustive.js";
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
  councils,
  wards,
  councilMemberships,
  committees,
  committeeMemberships,
  planningApplications,
  chCompanyCache,
} from "@workspace/db/schema";
import { and, eq, isNull } from "drizzle-orm";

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
  if (found[0]) {
    const existing = found[0];
    if (
      values.parliamentMemberId != null &&
      existing.parliamentMemberId == null
    ) {
      const [updated] = await db
        .update(people)
        .set({ parliamentMemberId: values.parliamentMemberId }).where(eq(people.slug, slug))
        .returning();
      if (updated) {
        console.log(`  Updated person ${slug}: parliamentMemberId=${values.parliamentMemberId}`);
        return updated;
      }
    }
    return existing;
  }
  const [p] = await db.insert(people).values({ slug, ...values }).returning();
  console.log(`  Created person: ${p.id} (${p.name})`);
  return p;
}

async function ensureOrg(
  slug: string,
  values: Omit<typeof organisations.$inferInsert, "slug">,
): Promise<OrgRow> {
  const found = await db.select().from(organisations).where(eq(organisations.slug, slug)).limit(1);
  if (found[0]) {
    const existing = found[0];
    if ("sector" in values && values.sector != null && existing.sector == null) {
      await db.update(organisations).set({ sector: values.sector }).where(eq(organisations.id, existing.id));
      return { ...existing, sector: values.sector } as OrgRow;
    }
    return existing;
  }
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
  amount?: string | null;
  rawSourceRowId?: number | null;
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
        amount: args.amount ?? null,
        reviewStatus: "auto_ingested",
        directness: "direct",
        confidenceBand: "medium",
        sourceId: args.source.id,
        rawSourceRowId: args.rawSourceRowId ?? null,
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
  rawSourceRowId?: number | null;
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
        rawSourceRowId: args.rawSourceRowId ?? null,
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
  rawSourceRowId?: number | null;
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
        rawSourceRowId: args.rawSourceRowId ?? null,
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
  rawSourceRowId?: number | null;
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
        rawSourceRowId: args.rawSourceRowId ?? null,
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

async function ensureRawRow(args: {
  source: SourceRow;
  rowIndex: number;
  rawData: unknown;
  createdAt: Date;
}) {
  const existing = await db
    .select({ id: sourceRecordsRaw.id })
    .from(sourceRecordsRaw)
    .where(
      and(
        eq(sourceRecordsRaw.sourceId, args.source.id),
        eq(sourceRecordsRaw.rowIndex, args.rowIndex),
      ),
    )
    .limit(1);

  if (existing[0]) return existing[0].id;

  const [raw] = await db
    .insert(sourceRecordsRaw)
    .values({
      sourceId: args.source.id,
      rawData: JSON.stringify(args.rawData),
      rowIndex: args.rowIndex,
      // Drizzle insert typing omits createdAt, so cast defensively.
      createdAt: args.createdAt,
    } as any)
    .returning();

  console.log(`  Created raw row ${raw.id} for source ${args.source.id} (rowIndex=${args.rowIndex})`);
  return raw.id;
}

function shiftDate(date: Date, days: number) {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

async function seedFeatureCoverage(opts: {
  srcEc: SourceRow;
  srcRegister: SourceRow;
  srcTravel: SourceRow;
  srcAppg: SourceRow;
}) {
  console.log("\nSeeding feature-coverage dataset for analytics endpoints...\n");

  const { srcEc, srcRegister, srcTravel, srcAppg } = opts;

  // Core raw created_at dates for filing lag buckets.
  const filingRecordDates = {
    lag0: new Date("2024-01-10T00:00:00Z"),
    lag3to7: new Date("2024-01-15T00:00:00Z"),
    lag8to30: new Date("2024-02-01T00:00:00Z"),
    lag31plus: new Date("2024-03-01T00:00:00Z"),
  };

  const rawEcLag0 = await ensureRawRow({
    source: srcEc,
    rowIndex: 101,
    rawData: { note: "fc filing bucket: 0-1d" },
    createdAt: shiftDate(filingRecordDates.lag0, -1),
  });
  const rawEcLag4 = await ensureRawRow({
    source: srcEc,
    rowIndex: 102,
    rawData: { note: "fc filing bucket: 2-7d" },
    createdAt: shiftDate(filingRecordDates.lag3to7, -4),
  });
  const rawEcLag15 = await ensureRawRow({
    source: srcEc,
    rowIndex: 103,
    rawData: { note: "fc filing bucket: 8-30d" },
    createdAt: shiftDate(filingRecordDates.lag8to30, -15),
  });
  const rawEcLag45 = await ensureRawRow({
    source: srcEc,
    rowIndex: 104,
    rawData: { note: "fc filing bucket: 31d+" },
    createdAt: shiftDate(filingRecordDates.lag31plus, -45),
  });

  const rawRegisterLag0 = await ensureRawRow({
    source: srcRegister,
    rowIndex: 201,
    rawData: { note: "fc filing bucket: 0-1d" },
    createdAt: shiftDate(filingRecordDates.lag0, -1),
  });
  const rawRegisterLag4 = await ensureRawRow({
    source: srcRegister,
    rowIndex: 202,
    rawData: { note: "fc filing bucket: 2-7d" },
    createdAt: shiftDate(filingRecordDates.lag3to7, -4),
  });
  const rawRegisterLag15 = await ensureRawRow({
    source: srcRegister,
    rowIndex: 203,
    rawData: { note: "fc filing bucket: 8-30d" },
    createdAt: shiftDate(filingRecordDates.lag8to30, -15),
  });
  const rawRegisterLag45 = await ensureRawRow({
    source: srcRegister,
    rowIndex: 204,
    rawData: { note: "fc filing bucket: 31d+" },
    createdAt: shiftDate(filingRecordDates.lag31plus, -45),
  });

  const rawTravelLag0 = await ensureRawRow({
    source: srcTravel,
    rowIndex: 301,
    rawData: { note: "fc filing bucket: 0-1d" },
    createdAt: shiftDate(filingRecordDates.lag0, -1),
  });
  const rawTravelLag4 = await ensureRawRow({
    source: srcTravel,
    rowIndex: 302,
    rawData: { note: "fc filing bucket: 2-7d" },
    createdAt: shiftDate(filingRecordDates.lag3to7, -4),
  });
  const rawTravelLag15 = await ensureRawRow({
    source: srcTravel,
    rowIndex: 303,
    rawData: { note: "fc filing bucket: 8-30d" },
    createdAt: shiftDate(filingRecordDates.lag8to30, -15),
  });
  const rawTravelLag45 = await ensureRawRow({
    source: srcTravel,
    rowIndex: 304,
    rawData: { note: "fc filing bucket: 31d+" },
    createdAt: shiftDate(filingRecordDates.lag31plus, -45),
  });

  const rawAppgLag0 = await ensureRawRow({
    source: srcAppg,
    rowIndex: 401,
    rawData: { note: "fc filing bucket: 0-1d" },
    createdAt: shiftDate(filingRecordDates.lag0, -1),
  });
  const rawAppgLag4 = await ensureRawRow({
    source: srcAppg,
    rowIndex: 402,
    rawData: { note: "fc filing bucket: 2-7d" },
    createdAt: shiftDate(filingRecordDates.lag3to7, -4),
  });
  const rawAppgLag15 = await ensureRawRow({
    source: srcAppg,
    rowIndex: 403,
    rawData: { note: "fc filing bucket: 8-30d" },
    createdAt: shiftDate(filingRecordDates.lag8to30, -15),
  });
  const rawAppgLag45 = await ensureRawRow({
    source: srcAppg,
    rowIndex: 404,
    rawData: { note: "fc filing bucket: 31d+" },
    createdAt: shiftDate(filingRecordDates.lag31plus, -45),
  });

  // Entities (keep slugs unique to avoid collisions with the default seed).
  const mpCentral = await ensurePerson("fc-mp-central", {
    name: "FC Central MP",
    party: "Green Party",
    chamber: "House of Commons",
    constituency: "Centralshire",
  });

  const mpAbsencePeerLinked1 = await ensurePerson("fc-mp-absence-linked-1", {
    name: "FC Absence Linked MP 1",
    party: "Green Party",
    chamber: "House of Commons",
    constituency: "Absenceborough",
  });

  const mpAbsencePeerMissing = await ensurePerson("fc-mp-absence-missing", {
    name: "FC Absence Missing MP",
    party: "Green Party",
    chamber: "House of Commons",
    constituency: "Missington",
  });

  const mpSharedB = await ensurePerson("fc-mp-shared-b", {
    name: "FC Shared MP B",
    party: "Labour",
    chamber: "House of Commons",
    constituency: "Sharedvale",
  });

  const mpPathTarget = await ensurePerson("fc-mp-path-target", {
    name: "FC Path Target MP",
    party: "Liberal Democrat",
    chamber: "House of Commons",
    constituency: "Targetshire",
  });

  const orgCentral = await ensureOrg("fc-org-central", {
    name: "FC Central Organisation Ltd",
    orgType: "Private company",
    sector: "Finance",
    companiesHouseId: "11111111",
  });

  const orgAbsence = await ensureOrg("fc-org-absence", {
    name: "FC Absence Comparator Org Ltd",
    orgType: "Private company",
    sector: "Finance",
    companiesHouseId: "22222222",
  });

  const orgMid = await ensureOrg("fc-org-mid", {
    name: "FC Graph Mid Organisation Ltd",
    orgType: "Private company",
    sector: "Technology",
    companiesHouseId: "33333333",
  });

  const orgDonorA = await ensureOrg("fc-org-donor-a", {
    name: "FC Donor Org A Ltd",
    orgType: "Private company",
    sector: "Energy",
    companiesHouseId: "44444444",
  });
  const orgDonorB = await ensureOrg("fc-org-donor-b", {
    name: "FC Donor Org B Ltd",
    orgType: "Private company",
    sector: "Defence",
    companiesHouseId: "55555555",
  });
  const orgDonorC = await ensureOrg("fc-org-donor-c", {
    name: "FC Donor Org C Ltd",
    orgType: "Private company",
    sector: "Property",
    companiesHouseId: "66666666",
  });

  const orgShared = await ensureOrg("fc-org-shared", {
    name: "FC Shared Intermediary Org Ltd",
    orgType: "Private company",
    sector: "Finance",
    companiesHouseId: "77777777",
  });

  const appgInfluence = await ensureAppg("fc-appg-influence", {
    name: "FC APPG Influence (demo)",
    purpose: "Demonstration of APPG influence surface fixtures.",
    category: "Demonstration",
  });

  // 1) Absence signals (donations): org funds some peers, not all.
  await ensureDonation({
    title: "FC absence donation linked #1",
    summary: "Demo: linked peer donation for absence signals.",
    person: mpCentral,
    org: orgAbsence,
    source: srcEc,
    amount: "1000.00",
    date: new Date("2024-01-01T00:00:00Z"),
    donorName: orgAbsence.name,
    donorType: "Company",
    rawSourceRowId: rawEcLag0,
  });
  await ensureDonation({
    title: "FC absence donation linked #2",
    summary: "Demo: linked peer donation for absence signals.",
    person: mpAbsencePeerLinked1,
    org: orgAbsence,
    source: srcEc,
    amount: "2000.00",
    date: new Date("2024-02-01T00:00:00Z"),
    donorName: orgAbsence.name,
    donorType: "Company",
  });
  // Note: mpAbsencePeerMissing intentionally has no donation linked to orgAbsence.

  // 2) Filing behaviour patterns (donations/interest/travel/appg), with explicit raw created_at lags.
  await ensureDonation({
    title: "FC filing donation lag bucket 0-1d",
    summary: "Demo: donation with raw created_at ~1 day before record date.",
    person: mpCentral,
    org: orgCentral,
    source: srcEc,
    amount: "3000.00",
    date: filingRecordDates.lag0,
    donorName: orgCentral.name,
    donorType: "Company",
    rawSourceRowId: rawEcLag0,
  });
  await ensureDonation({
    title: "FC filing donation lag bucket 2-7d",
    summary: "Demo: donation with raw created_at 4 days before record date.",
    person: mpCentral,
    org: orgCentral,
    source: srcEc,
    amount: "3001.00",
    date: filingRecordDates.lag3to7,
    donorName: orgCentral.name,
    donorType: "Company",
    rawSourceRowId: rawEcLag4,
  });
  await ensureDonation({
    title: "FC filing donation lag bucket 8-30d",
    summary: "Demo: donation with raw created_at 15 days before record date.",
    person: mpCentral,
    org: orgCentral,
    source: srcEc,
    amount: "3002.00",
    date: filingRecordDates.lag8to30,
    donorName: orgCentral.name,
    donorType: "Company",
    rawSourceRowId: rawEcLag15,
  });
  await ensureDonation({
    title: "FC filing donation lag bucket 31d+",
    summary: "Demo: donation with raw created_at 45 days before record date.",
    person: mpCentral,
    org: orgCentral,
    source: srcEc,
    amount: "3003.00",
    date: filingRecordDates.lag31plus,
    donorName: orgCentral.name,
    donorType: "Company",
    rawSourceRowId: rawEcLag45,
  });

  await ensureInterest({
    title: "FC filing interest lag 0-1d",
    summary: "Demo: interest with raw created_at ~1 day before record date.",
    person: mpCentral,
    org: orgCentral,
    source: srcRegister,
    date: shiftDate(filingRecordDates.lag0, 0),
    interestType: "Remunerated role (demo)",
    description: "Synthetic interest for filing behaviour tests.",
    rawSourceRowId: rawRegisterLag0,
  });
  await ensureInterest({
    title: "FC filing interest lag 2-7d",
    summary: "Demo: interest with raw created_at 4 days before record date.",
    person: mpCentral,
    org: orgCentral,
    source: srcRegister,
    date: shiftDate(filingRecordDates.lag3to7, 0),
    interestType: "Unpaid role (demo)",
    description: "Synthetic interest for filing behaviour tests.",
    rawSourceRowId: rawRegisterLag4,
  });
  await ensureInterest({
    title: "FC filing interest lag 8-30d",
    summary: "Demo: interest with raw created_at 15 days before record date.",
    person: mpCentral,
    org: orgCentral,
    source: srcRegister,
    date: shiftDate(filingRecordDates.lag8to30, 0),
    interestType: "Shareholding role (demo)",
    description: "Synthetic interest for filing behaviour tests.",
    rawSourceRowId: rawRegisterLag15,
  });
  await ensureInterest({
    title: "FC filing interest lag 31d+",
    summary: "Demo: interest with raw created_at 45 days before record date.",
    person: mpCentral,
    org: orgCentral,
    source: srcRegister,
    date: shiftDate(filingRecordDates.lag31plus, 0),
    interestType: "Advisory role (demo)",
    description: "Synthetic interest for filing behaviour tests.",
    rawSourceRowId: rawRegisterLag45,
  });

  await ensureTravel({
    title: "FC filing travel lag 0-1d",
    summary: "Demo: travel with raw created_at ~1 day before record date.",
    person: mpCentral,
    org: orgCentral,
    source: srcTravel,
    date: shiftDate(filingRecordDates.lag0, 0),
    amount: "250.00",
    destination: "Lisbon, Portugal",
    purpose: "Synthetic travel fixture.",
    cost: "250.00",
    sponsor: orgCentral.name,
    travelDates: "10–12 Jan 2024",
    rawSourceRowId: rawTravelLag0,
  });
  await ensureTravel({
    title: "FC filing travel lag 2-7d",
    summary: "Demo: travel with raw created_at 4 days before record date.",
    person: mpCentral,
    org: orgCentral,
    source: srcTravel,
    date: shiftDate(filingRecordDates.lag3to7, 0),
    amount: "251.00",
    destination: "Dublin, Ireland",
    purpose: "Synthetic travel fixture.",
    cost: "251.00",
    sponsor: orgCentral.name,
    travelDates: "15–16 Jan 2024",
    rawSourceRowId: rawTravelLag4,
  });
  await ensureTravel({
    title: "FC filing travel lag 8-30d",
    summary: "Demo: travel with raw created_at 15 days before record date.",
    person: mpCentral,
    org: orgCentral,
    source: srcTravel,
    date: shiftDate(filingRecordDates.lag8to30, 0),
    amount: "252.00",
    destination: "Paris, France",
    purpose: "Synthetic travel fixture.",
    cost: "252.00",
    sponsor: orgCentral.name,
    travelDates: "1–3 Feb 2024",
    rawSourceRowId: rawTravelLag15,
  });
  await ensureTravel({
    title: "FC filing travel lag 31d+",
    summary: "Demo: travel with raw created_at 45 days before record date.",
    person: mpCentral,
    org: orgCentral,
    source: srcTravel,
    date: shiftDate(filingRecordDates.lag31plus, 0),
    amount: "253.00",
    destination: "Rome, Italy",
    purpose: "Synthetic travel fixture.",
    cost: "253.00",
    sponsor: orgCentral.name,
    travelDates: "1–2 Mar 2024",
    rawSourceRowId: rawTravelLag45,
  });

  await ensureAppgOfficer({
    title: "FC filing appg_officer lag 0-1d",
    summary: "Demo: APPG officer record with raw created_at ~1 day before record date.",
    person: mpCentral,
    appg: appgInfluence,
    source: srcAppg,
    date: shiftDate(filingRecordDates.lag0, 0),
    role: "Chair",
    appointedDate: shiftDate(filingRecordDates.lag0, 0),
    rawSourceRowId: rawAppgLag0,
  });
  await ensureAppgOfficer({
    title: "FC filing appg_officer lag 2-7d",
    summary: "Demo: APPG officer record with raw created_at 4 days before record date.",
    person: mpCentral,
    appg: appgInfluence,
    source: srcAppg,
    date: shiftDate(filingRecordDates.lag3to7, 0),
    role: "Vice-Chair",
    appointedDate: shiftDate(filingRecordDates.lag3to7, 0),
    rawSourceRowId: rawAppgLag4,
  });
  await ensureAppgOfficer({
    title: "FC filing appg_officer lag 8-30d",
    summary: "Demo: APPG officer record with raw created_at 15 days before record date.",
    person: mpCentral,
    appg: appgInfluence,
    source: srcAppg,
    date: shiftDate(filingRecordDates.lag8to30, 0),
    role: "Secretary",
    appointedDate: shiftDate(filingRecordDates.lag8to30, 0),
    rawSourceRowId: rawAppgLag15,
  });
  await ensureAppgOfficer({
    title: "FC filing appg_officer lag 31d+",
    summary: "Demo: APPG officer record with raw created_at 45 days before record date.",
    person: mpCentral,
    appg: appgInfluence,
    source: srcAppg,
    date: shiftDate(filingRecordDates.lag31plus, 0),
    role: "Treasurer",
    appointedDate: shiftDate(filingRecordDates.lag31plus, 0),
    rawSourceRowId: rawAppgLag45,
  });

  // APPG support records are needed for organisation-page filing behaviour (appg_support + raw rows).
  await ensureAppgSupport({
    title: "FC filing appg_support lag 0-1d",
    summary: "Demo: APPG support with raw created_at ~1 day before record date.",
    appg: appgInfluence,
    org: orgCentral,
    source: srcAppg,
    date: shiftDate(filingRecordDates.lag0, 0),
    supportType: "Secretariat and research",
    value: "10000.00",
    provider: orgCentral.name,
    disclosedByPerson: mpCentral,
    rawSourceRowId: rawAppgLag0,
  });
  await ensureAppgSupport({
    title: "FC filing appg_support lag 2-7d",
    summary: "Demo: APPG support with raw created_at 4 days before record date.",
    appg: appgInfluence,
    org: orgCentral,
    source: srcAppg,
    date: shiftDate(filingRecordDates.lag3to7, 0),
    supportType: "Event sponsorship",
    value: "10001.00",
    provider: orgCentral.name,
    disclosedByPerson: mpCentral,
    rawSourceRowId: rawAppgLag4,
  });
  await ensureAppgSupport({
    title: "FC filing appg_support lag 8-30d",
    summary: "Demo: APPG support with raw created_at 15 days before record date.",
    appg: appgInfluence,
    org: orgCentral,
    source: srcAppg,
    date: shiftDate(filingRecordDates.lag8to30, 0),
    supportType: "Events sponsorship",
    value: "10002.00",
    provider: orgCentral.name,
    disclosedByPerson: mpCentral,
    rawSourceRowId: rawAppgLag15,
  });
  await ensureAppgSupport({
    title: "FC filing appg_support lag 31d+",
    summary: "Demo: APPG support with raw created_at 45 days before record date.",
    appg: appgInfluence,
    org: orgCentral,
    source: srcAppg,
    date: shiftDate(filingRecordDates.lag31plus, 0),
    supportType: "Research support",
    value: "10003.00",
    provider: orgCentral.name,
    disclosedByPerson: mpCentral,
    rawSourceRowId: rawAppgLag45,
  });

  // 3) Same-day clusters + burst activity for person central.
  const sameDay = new Date("2024-06-15T00:00:00Z");
  await ensureDonation({
    title: "FC same-day cluster donation A1",
    summary: "Demo: same-day co-occurrence fixture (donation).",
    person: mpCentral,
    org: orgDonorA,
    source: srcEc,
    amount: "9000.00",
    date: sameDay,
    donorName: orgDonorA.name,
    donorType: "Company",
  });
  await ensureDonation({
    title: "FC same-day cluster donation B1",
    summary: "Demo: same-day co-occurrence fixture (donation).",
    person: mpCentral,
    org: orgDonorB,
    source: srcEc,
    amount: "9001.00",
    date: sameDay,
    donorName: orgDonorB.name,
    donorType: "Company",
  });
  await ensureDonation({
    title: "FC same-day cluster donation C1",
    summary: "Demo: same-day co-occurrence fixture (donation).",
    person: mpCentral,
    org: orgDonorC,
    source: srcEc,
    amount: "9002.00",
    date: sameDay,
    donorName: orgDonorC.name,
    donorType: "Company",
  });

  // Burst activity concentrated in a 30-day window.
  const burstDates = [
    "2024-07-01T00:00:00Z",
    "2024-07-05T00:00:00Z",
    "2024-07-10T00:00:00Z",
    "2024-07-15T00:00:00Z",
    "2024-07-20T00:00:00Z",
  ].map((s) => new Date(s));
  for (let i = 0; i < burstDates.length; i++) {
    const d = burstDates[i]!;
    const donor = i % 2 === 0 ? orgDonorA : orgDonorB;
    await ensureDonation({
      title: `FC burst donation ${i + 1}`,
      summary: "Demo: burst co-occurrence fixture (donation).",
      person: mpCentral,
      org: donor,
      source: srcEc,
      amount: String(12000 + i * 11) + ".00",
      date: d,
      donorName: donor.name,
      donorType: "Company",
    });
  }

  // 4) Role switching: organisation appears across multiple record types over months.
  // Already created donations on Jan/Feb/Mar (organisationId = orgCentral).
  // Add additional month-spread: one donation in Apr, one interest in May, one travel in May, app support in Apr.
  await ensureDonation({
    title: "FC role switching donation Apr",
    summary: "Demo: organisation central donation in April.",
    person: mpCentral,
    org: orgCentral,
    source: srcEc,
    amount: "3100.00",
    date: new Date("2024-04-10T00:00:00Z"),
    donorName: orgCentral.name,
    donorType: "Company",
    rawSourceRowId: rawEcLag0,
  });
  await ensureInterest({
    title: "FC role switching interest May",
    summary: "Demo: organisation central interest in May.",
    person: mpCentral,
    org: orgCentral,
    source: srcRegister,
    date: new Date("2024-05-12T00:00:00Z"),
    interestType: "Advisory role (demo)",
    description: "Demo: interest for role switching.",
    rawSourceRowId: rawRegisterLag4,
  });
  await ensureTravel({
    title: "FC role switching travel May",
    summary: "Demo: organisation central travel in May.",
    person: mpCentral,
    org: orgCentral,
    source: srcTravel,
    date: new Date("2024-05-28T00:00:00Z"),
    amount: "260.00",
    destination: "Edinburgh, UK",
    purpose: "Demo: travel for role switching.",
    cost: "260.00",
    sponsor: orgCentral.name,
    travelDates: "28–30 May 2024",
    rawSourceRowId: rawTravelLag15,
  });

  // 5) Edge volatility: same organisation -> same person across multiple distinct years.
  await ensureDonation({
    title: "FC edge volatility donation 2023",
    summary: "Demo: earlier-year donation to create recurring edge volatility.",
    person: mpCentral,
    org: orgCentral,
    source: srcEc,
    amount: "7777.00",
    date: new Date("2023-08-20T00:00:00Z"),
    donorName: orgCentral.name,
    donorType: "Company",
    rawSourceRowId: rawEcLag0,
  });
  await ensureDonation({
    title: "FC edge volatility donation 2024",
    summary: "Demo: later-year donation to keep the edge recurring.",
    person: mpCentral,
    org: orgCentral,
    source: srcEc,
    amount: "7778.00",
    date: new Date("2024-08-20T00:00:00Z"),
    donorName: orgCentral.name,
    donorType: "Company",
    rawSourceRowId: rawEcLag45,
  });

  // 6) Temporal gaps: large gap between donation record dates for person central.
  // (The 2023 and 2024 donations already create a measurable largest gap.)

  // 7) Shared intermediaries: same intermediary organisation connects two MPs repeatedly (v1).
  await ensureDonation({
    title: "FC shared intermediary donation to central person",
    summary: "Demo: intermediary organisation donating to central MP.",
    person: mpCentral,
    org: orgShared,
    source: srcEc,
    amount: "14000.00",
    date: new Date("2024-06-01T00:00:00Z"),
    donorName: orgShared.name,
    donorType: "Company",
  });
  await ensureDonation({
    title: "FC shared intermediary donation to shared MP B",
    summary: "Demo: intermediary organisation donating to shared MP B.",
    person: mpSharedB,
    org: orgShared,
    source: srcEc,
    amount: "15000.00",
    date: new Date("2024-06-02T00:00:00Z"),
    donorName: orgShared.name,
    donorType: "Company",
  });

  // 8) Graph path traversal: central person -> orgMid (interest) -> pathTarget (donation).
  await ensureInterest({
    title: "FC graph path interest: central -> orgMid",
    summary: "Demo: interest to create person -> organisation edge for graph traversal.",
    person: mpCentral,
    org: orgMid,
    source: srcRegister,
    date: new Date("2024-03-10T00:00:00Z"),
    interestType: "Advisory role (demo)",
    description: "Demo: interest edge for graph path traversal.",
    rawSourceRowId: rawRegisterLag0,
  });
  await ensureDonation({
    title: "FC graph path donation: orgMid -> pathTarget",
    summary: "Demo: donation to create organisation -> person edge for graph traversal.",
    person: mpPathTarget,
    org: orgMid,
    source: srcEc,
    amount: "16000.00",
    date: new Date("2024-03-20T00:00:00Z"),
    donorName: orgMid.name,
    donorType: "Company",
    rawSourceRowId: rawEcLag4,
  });

  // 8b) Operational duplicates fixture (same title/amount/source, different recipients).
  await ensureDonation({
    title: "FC duplicate donation fixture",
    summary: "Demo: creates duplicates group for operational possible-duplicates checks.",
    person: mpCentral,
    org: orgDonorA,
    source: srcEc,
    amount: "9999.00",
    date: new Date("2024-06-30T00:00:00Z"),
    donorName: orgDonorA.name,
    donorType: "Company",
  });
  await ensureDonation({
    title: "FC duplicate donation fixture",
    summary: "Demo: creates duplicates group for operational possible-duplicates checks.",
    person: mpSharedB,
    org: orgDonorB,
    source: srcEc,
    amount: "9999.00",
    date: new Date("2024-06-30T00:00:00Z"),
    donorName: orgDonorB.name,
    donorType: "Company",
  });

  // 9) APPG influence surface: central person already officer + support linked to appgInfluence.
  // Associated organisations come from donations/interests linked to those people.
  await ensureDonation({
    title: "FC appg influence donation to central person from donorA",
    summary: "Demo: donation connected to an APPG officer person.",
    person: mpCentral,
    org: orgDonorA,
    source: srcEc,
    amount: "21000.00",
    date: new Date("2024-02-05T00:00:00Z"),
    donorName: orgDonorA.name,
    donorType: "Company",
  });
}

type CouncilRow = typeof councils.$inferSelect;
type WardRow = typeof wards.$inferSelect;
type CommitteeRow = typeof committees.$inferSelect;

async function ensureCouncil(
  slug: string,
  values: Omit<typeof councils.$inferInsert, "slug" | "id" | "createdAt" | "updatedAt">,
): Promise<CouncilRow> {
  const found = await db.select().from(councils).where(eq(councils.slug, slug)).limit(1);
  if (found[0]) return found[0];
  const [c] = await db.insert(councils).values({ slug, ...values }).returning();
  console.log(`  Created council: ${c.id} (${c.name})`);
  return c;
}

async function ensureWard(
  councilId: number,
  slug: string,
  name: string,
  gssCode: string | null,
): Promise<WardRow> {
  const found = await db
    .select()
    .from(wards)
    .where(and(eq(wards.councilId, councilId), eq(wards.slug, slug)))
    .limit(1);
  if (found[0]) return found[0];
  const [w] = await db
    .insert(wards)
    .values({ councilId, slug, name, gssCode })
    .returning();
  console.log(`  Created ward: ${w.name} (${slug})`);
  return w;
}

async function ensureCouncilMembershipRow(args: {
  personId: number;
  councilId: number;
  wardId: number | null;
  role: string;
  party: string | null;
  sourceId: number;
}): Promise<void> {
  const found = await db
    .select({ id: councilMemberships.id })
    .from(councilMemberships)
    .where(
      and(
        eq(councilMemberships.personId, args.personId),
        eq(councilMemberships.councilId, args.councilId),
        args.wardId == null
          ? isNull(councilMemberships.wardId)
          : eq(councilMemberships.wardId, args.wardId),
        eq(councilMemberships.role, args.role),
      ),
    )
    .limit(1);
  if (found[0]) return;
  await db.insert(councilMemberships).values({
    personId: args.personId,
    councilId: args.councilId,
    wardId: args.wardId,
    role: args.role,
    party: args.party,
    validFrom: null,
    validTo: null,
    sourceId: args.sourceId,
  });
  console.log(`  Council membership: person ${args.personId} @ council ${args.councilId}`);
}

async function ensureCommitteeRow(
  councilId: number,
  slug: string,
  name: string,
  committeeType: string | null,
): Promise<CommitteeRow> {
  const found = await db
    .select()
    .from(committees)
    .where(and(eq(committees.councilId, councilId), eq(committees.slug, slug)))
    .limit(1);
  if (found[0]) return found[0];
  const [c] = await db
    .insert(committees)
    .values({ councilId, slug, name, committeeType })
    .returning();
  console.log(`  Created committee: ${c.name}`);
  return c;
}

async function ensureCommitteeMembershipRow(args: {
  committeeId: number;
  personId: number;
  role: string | null;
  sourceId: number;
}): Promise<void> {
  const found = await db
    .select({ id: committeeMemberships.id })
    .from(committeeMemberships)
    .where(
      and(
        eq(committeeMemberships.committeeId, args.committeeId),
        eq(committeeMemberships.personId, args.personId),
      ),
    )
    .limit(1);
  if (found[0]) return;
  await db.insert(committeeMemberships).values({
    committeeId: args.committeeId,
    personId: args.personId,
    role: args.role,
    validFrom: null,
    validTo: null,
    sourceId: args.sourceId,
  });
}

async function ensurePlanningAppRow(args: {
  councilId: number;
  reference: string;
  title: string | null;
  addressText: string | null;
  applicantRaw: string;
  organisationId: number | null;
  status: string | null;
  sourceId: number;
  sourceUrl: string | null;
}): Promise<void> {
  const found = await db
    .select({ id: planningApplications.id })
    .from(planningApplications)
    .where(
      and(
        eq(planningApplications.councilId, args.councilId),
        eq(planningApplications.reference, args.reference),
      ),
    )
    .limit(1);
  if (found[0]) return;
  await db.insert(planningApplications).values(args);
  console.log(`  Planning app ${args.reference}`);
}

/**
 * SEED_PROFILE=local-demo — Riversdale council, 4 councillors (incl. Eleanor Whitfield MP overlap), planning, CH cache stub.
 */
async function seedLocalDemoFixtures(opts: {
  eleanor: PersonRow;
  orgWhitfield: OrgRow;
}): Promise<void> {
  console.log("\nSeeding local-demo (council + planning)...\n");

  const srcLocal = await ensureSource("Demo: Riversdale council member list", {
    sourceType: "manual_entry",
    url: "https://example.gov.uk/riversdale/members",
    retrievedAt: new Date("2025-03-01T12:00:00Z"),
    excerpt: "Synthetic councillor roster for local influence demo.",
    reviewStatus: "auto_ingested",
  });

  const council = await ensureCouncil("riversdale", {
    name: "Riversdale Borough Council",
    country: "England",
    gssCode: "E09000001",
    tier: "unitary",
    websiteUrl: "https://example.gov.uk/riversdale",
  });

  const wNorth = await ensureWard(council.id, "north", "North Ward", null);
  const wSouth = await ensureWard(council.id, "south", "South Ward", null);

  const ada = await ensurePerson("ada-huxley", {
    name: "Cllr Ada Huxley",
    party: "Green Party",
    chamber: null,
    constituency: null,
  });
  const ben = await ensurePerson("ben-okonkwo", {
    name: "Cllr Ben Okonkwo",
    party: "Labour",
    chamber: null,
    constituency: null,
  });
  const clara = await ensurePerson("clara-singh", {
    name: "Cllr Clara Singh",
    party: "Conservative",
    chamber: null,
    constituency: null,
  });

  await ensureCouncilMembershipRow({
    personId: opts.eleanor.id,
    councilId: council.id,
    wardId: wNorth.id,
    role: "councillor",
    party: "Conservative",
    sourceId: srcLocal.id,
  });
  await ensureCouncilMembershipRow({
    personId: ada.id,
    councilId: council.id,
    wardId: wSouth.id,
    role: "councillor",
    party: "Green Party",
    sourceId: srcLocal.id,
  });
  await ensureCouncilMembershipRow({
    personId: ben.id,
    councilId: council.id,
    wardId: wNorth.id,
    role: "councillor",
    party: "Labour",
    sourceId: srcLocal.id,
  });
  await ensureCouncilMembershipRow({
    personId: clara.id,
    councilId: council.id,
    wardId: wSouth.id,
    role: "councillor",
    party: "Conservative",
    sourceId: srcLocal.id,
  });

  const planningCommittee = await ensureCommitteeRow(
    council.id,
    "planning",
    "Planning committee",
    "planning",
  );
  await ensureCommitteeMembershipRow({
    committeeId: planningCommittee.id,
    personId: ada.id,
    role: "chair",
    sourceId: srcLocal.id,
  });
  await ensureCommitteeMembershipRow({
    committeeId: planningCommittee.id,
    personId: opts.eleanor.id,
    role: "member",
    sourceId: srcLocal.id,
  });

  await ensurePlanningAppRow({
    councilId: council.id,
    reference: "RV/2024/0892",
    title: "Warehouse extension, Industrial Estate",
    addressText: "Unit 4, Riversdale Industrial Estate",
    applicantRaw: opts.orgWhitfield.name,
    organisationId: opts.orgWhitfield.id,
    status: "approved",
    sourceId: srcLocal.id,
    sourceUrl: "https://example.gov.uk/planning/RV-2024-0892",
  });
  await ensurePlanningAppRow({
    councilId: council.id,
    reference: "RV/2024/0901",
    title: "Change of use to café",
    addressText: "12 High Street",
    applicantRaw: "Independent applicant (demo)",
    organisationId: null,
    status: "pending",
    sourceId: srcLocal.id,
    sourceUrl: null,
  });

  const chRows = await db
    .select({ id: chCompanyCache.id })
    .from(chCompanyCache)
    .where(eq(chCompanyCache.companyNumber, "12345678"))
    .limit(1);
  if (chRows.length === 0) {
    await db.insert(chCompanyCache).values({
      companyNumber: "12345678",
      profileJson: { company_name: "Whitfield Industrial Holdings Ltd", type: "demo seed" },
      officersJson: [],
      pscsJson: [],
    });
    console.log("  CH company cache stub for 12345678");
  }

  console.log("\nLocal-demo: GET /api/local/councils/riversdale\n");
}

async function seed() {
  console.log("Seeding database (idempotent demo dataset)...\n");

  const seedProfile = process.env.SEED_PROFILE ?? "default";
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

  /* Fictional demo person — deliberately NOT linked to a real Parliament id (that would show a real MP's data on a made-up profile). */
  const eleanor = await ensurePerson("eleanor-whitfield", {
    name: "Rt Hon Eleanor Whitfield MP",
    party: "Conservative",
    chamber: "House of Commons",
    constituency: "North Wiltshire",
    parliamentMemberId: null,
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
    sector: "Property",
    companiesHouseId: "12345678",
  });

  const orgTrust = await ensureOrg("north-wiltshire-charitable-trust", {
    name: "North Wiltshire Charitable Trust",
    orgType: "Charity",
    sector: "Healthcare",
    companiesHouseId: null,
  });

  const orgCenturion = await ensureOrg("centurion-policy-forum", {
    name: "Centurion Policy Forum Ltd",
    orgType: "Private company",
    sector: "Finance",
    companiesHouseId: "22334455",
  });

  const orgSummit = await ensureOrg("summit-travel-hospitality", {
    name: "Summit Travel & Hospitality Group Ltd",
    orgType: "Private company",
    sector: "Property",
    companiesHouseId: "33445566",
  });

  const orgClarity = await ensureOrg("clarity-digital-advocacy", {
    name: "Clarity Digital Advocacy Ltd",
    orgType: "Private company",
    sector: "Technology",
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
    title: "Donation from Whitfield Industrial Holdings (pre-2020 demo)",
    summary: "Historical donation for date filter testing (demo).",
    person: eleanor,
    org: orgWhitfield,
    source: srcEc,
    amount: "12000.00",
    date: new Date("2019-05-15"),
    donorName: "Whitfield Industrial Holdings Ltd",
    donorType: "Company",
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
    amount: "1240.00",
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

  if (seedProfile === "stress") {
    await seedFeatureCoverage({ srcEc, srcRegister, srcTravel, srcAppg });
    await seedLocalDemoFixtures({ eleanor, orgWhitfield });
    await seedStressExhaustive({ srcEc, srcRegister, srcTravel, srcAppg, eleanor, orgWhitfield });
  } else {
    if (seedProfile === "feature-coverage") {
      await seedFeatureCoverage({ srcEc, srcRegister, srcTravel, srcAppg });
    }
    if (seedProfile === "local-demo") {
      await seedLocalDemoFixtures({ eleanor, orgWhitfield });
    }
  }

  console.log("\nSeed complete.");
  if (seedProfile === "stress") {
    console.log(
      "Stress profile: default + feature-coverage + local-demo + exhaustive stress fixtures (see docs/SEED-STRESS.md).",
    );
  } else if (seedProfile === "feature-coverage") {
    console.log("Feature-coverage fixtures added for analytics endpoints.");
  } else if (seedProfile === "local-demo") {
    console.log("Includes local-demo: Riversdale council, planning apps, CH cache stub.");
  } else {
    console.log("Demo dataset includes donations, interests, travel, APPG officers/support.");
  }
  console.log("\nTry:");
  console.log("  /person/eleanor-whitfield");
  console.log("  /person/marcus-chen");
  console.log("  /person/amelia-grant");
  console.log("  /appg/climate-energy-parliamentary");
  if (firstEcRecord[0]) console.log(`  /records/${firstEcRecord[0].id}`);
  if (seedProfile === "stress") {
    console.log("  /person/stress-hop-person-0");
    console.log("  /organisation/stress-hop-org-0");
  }
  if (seedProfile === "local-demo" || seedProfile === "stress") {
    console.log("  GET /api/local/councils/riversdale");
    console.log("  GET /api/local/planning/1 (after push — use id from JSON)");
  }

  await pool.end();
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
