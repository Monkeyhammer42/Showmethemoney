import { db } from "../index";
import { records } from "../schema/records";
import { sources } from "../schema/sources";
import { people } from "../schema/people";
import { organisations } from "../schema/organisations";
import { eq, sql, and, gte, desc, inArray } from "drizzle-orm";
import { APPROVED_STATUSES } from "./records";

export type TrendingDonation = {
  recordId: number;
  title: string;
  amount: string;
  date: string | null;
  personName: string | null;
  personSlug: string | null;
  organisationName: string | null;
  organisationSlug: string | null;
  sourceName: string;
};

const TRENDING_MIN_AMOUNT = 0;
const TRENDING_DAYS = 365;
const TRENDING_LIMIT = 10;

export async function getTrendingDonations(opts?: {
  days?: number;
  minAmount?: number;
  limit?: number;
}): Promise<TrendingDonation[]> {
  const days = opts?.days ?? TRENDING_DAYS;
  const minAmount = opts?.minAmount ?? TRENDING_MIN_AMOUNT;
  const limit = opts?.limit ?? TRENDING_LIMIT;

  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);

  const rows = await db
    .select({
      recordId: records.id,
      title: records.title,
      amount: records.amount,
      date: records.date,
      personId: records.personId,
      organisationId: records.organisationId,
      sourceName: sources.name,
    })
    .from(records)
    .innerJoin(sources, eq(records.sourceId, sources.id))
    .where(
      and(
        eq(records.recordType, "donation"),
        inArray(records.reviewStatus, APPROVED_STATUSES),
        gte(records.date, cutoff),
        sql`CAST(${records.amount} AS NUMERIC) >= ${minAmount}`,
      ),
    )
    // Newest first — never ordered by amount (no rankings).
    .orderBy(desc(records.date), desc(records.id))
    .limit(limit);

  const result: TrendingDonation[] = [];
  for (const r of rows) {
    let personName: string | null = null;
    let personSlug: string | null = null;
    let organisationName: string | null = null;
    let organisationSlug: string | null = null;

    if (r.personId) {
      const p = await db.select({ name: people.name, slug: people.slug }).from(people).where(eq(people.id, r.personId)).limit(1);
      if (p[0]) {
        personName = p[0].name;
        personSlug = p[0].slug;
      }
    }
    if (r.organisationId) {
      const o = await db.select({ name: organisations.name, slug: organisations.slug }).from(organisations).where(eq(organisations.id, r.organisationId)).limit(1);
      if (o[0]) {
        organisationName = o[0].name;
        organisationSlug = o[0].slug;
      }
    }

    result.push({
      recordId: r.recordId,
      title: r.title,
      amount: r.amount ?? "0",
      date: r.date ? r.date.toISOString() : null,
      personName,
      personSlug,
      organisationName,
      organisationSlug,
      sourceName: r.sourceName,
    });
  }

  return result;
}
