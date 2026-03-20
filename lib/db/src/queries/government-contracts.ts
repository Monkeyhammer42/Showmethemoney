import { db } from "../index";
import { governmentContracts } from "../schema/government-contracts";
import { eq, desc } from "drizzle-orm";

export type GovernmentContractSummary = {
  id: number;
  title: string;
  value: string | null;
  awardingBody: string | null;
  awardDate: string | null;
  sourceUrl: string | null;
};

export async function getContractsByOrganisation(organisationId: number): Promise<GovernmentContractSummary[]> {
  const rows = await db
    .select({
      id: governmentContracts.id,
      title: governmentContracts.title,
      value: governmentContracts.value,
      awardingBody: governmentContracts.awardingBody,
      awardDate: governmentContracts.awardDate,
      sourceUrl: governmentContracts.sourceUrl,
    })
    .from(governmentContracts)
    .where(eq(governmentContracts.organisationId, organisationId))
    .orderBy(desc(governmentContracts.awardDate));

  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    value: r.value,
    awardingBody: r.awardingBody,
    awardDate: r.awardDate ? r.awardDate.toISOString() : null,
    sourceUrl: r.sourceUrl,
  }));
}
