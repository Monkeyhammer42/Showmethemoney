import { db } from "../index";
import { people } from "../schema/people";
import { records } from "../schema/records";
import { sources } from "../schema/sources";
import { eq, sql } from "drizzle-orm";

export type PersonRecord = {
  id: number;
  title: string;
  recordType: string;
  date: string | null;
  amount: string | null;
  reviewStatus: string;
  directness: string;
  sourceId: number;
  sourceName: string;
};

export type PersonProfile = {
  id: number;
  name: string;
  slug: string;
  party: string | null;
  chamber: string | null;
  constituency: string | null;
  summaryStats: {
    totalRecords: number;
    totalDonations: number;
    totalInterests: number;
    totalTravel: number;
  };
  records: PersonRecord[];
};

export async function getPersonProfilePageData(slug: string): Promise<PersonProfile | null> {
  const personRows = await db
    .select()
    .from(people)
    .where(eq(people.slug, slug))
    .limit(1);

  if (personRows.length === 0) return null;

  const person = personRows[0];

  const personRecords = await db
    .select({
      id: records.id,
      title: records.title,
      recordType: records.recordType,
      date: records.date,
      amount: records.amount,
      reviewStatus: records.reviewStatus,
      directness: records.directness,
      sourceId: sources.id,
      sourceName: sources.name,
    })
    .from(records)
    .innerJoin(sources, eq(records.sourceId, sources.id))
    .where(eq(records.personId, person.id))
    .orderBy(sql`${records.date} DESC NULLS LAST`);

  const totalDonations = personRecords.filter((r) => r.recordType === "donation").length;
  const totalInterests = personRecords.filter((r) => r.recordType === "interest").length;
  const totalTravel = personRecords.filter((r) => r.recordType === "travel").length;

  return {
    id: person.id,
    name: person.name,
    slug: person.slug,
    party: person.party,
    chamber: person.chamber,
    constituency: person.constituency,
    summaryStats: {
      totalRecords: personRecords.length,
      totalDonations,
      totalInterests,
      totalTravel,
    },
    records: personRecords.map((r) => ({
      ...r,
      date: r.date ? r.date.toISOString() : null,
    })),
  };
}
