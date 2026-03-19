import { db } from "../index";
import { records } from "../schema/records";
import { eq, sql, and, inArray } from "drizzle-orm";
import { APPROVED_STATUSES } from "./records";
import { getSharedIntermediaries } from "./graph";

type EntityType = "person" | "organisation" | "appg";

function getEntityFilter(entityType: EntityType, entityId: number) {
  switch (entityType) {
    case "person":
      return eq(records.personId, entityId);
    case "organisation":
      return eq(records.organisationId, entityId);
    case "appg":
      return eq(records.appgId, entityId);
    default:
      return eq(records.id, -1);
  }
}

export type EntityOverview = {
  entityType: EntityType;
  entityId: number;
  totalRecords: number;
  donations: number;
  interests: number;
  travel: number;
};

export type CompareEntitiesResult = {
  left: EntityOverview;
  right: EntityOverview;
  sharedOrganisations: Array<{
    organisationId: number;
    organisationName: string;
    organisationSlug: string;
    evidenceBand: "High" | "Medium" | "Low";
    donationCount: number;
    interestCount: number;
    totalAmount: string;
  }>;
};

export async function getCompareEntities(opts: {
  leftType: EntityType;
  leftId: number;
  rightType: EntityType;
  rightId: number;
}): Promise<CompareEntitiesResult> {
  const leftWhere = getEntityFilter(opts.leftType, opts.leftId);
  const rightWhere = getEntityFilter(opts.rightType, opts.rightId);

  const approvedFilter = inArray(records.reviewStatus, APPROVED_STATUSES);
  const [leftRow, rightRow] = await Promise.all([
    db
      .select({
        totalRecords: sql<number>`count(*)`.as("totalRecords"),
        donations: sql<number>`sum(case when ${records.recordType} = 'donation' then 1 else 0 end)`.as("donations"),
        interests: sql<number>`sum(case when ${records.recordType} = 'interest' then 1 else 0 end)`.as("interests"),
        travel: sql<number>`sum(case when ${records.recordType} = 'travel' then 1 else 0 end)`.as("travel"),
      })
      .from(records)
      .where(and(leftWhere, approvedFilter))
      .limit(1),
    db
      .select({
        totalRecords: sql<number>`count(*)`.as("totalRecords"),
        donations: sql<number>`sum(case when ${records.recordType} = 'donation' then 1 else 0 end)`.as("donations"),
        interests: sql<number>`sum(case when ${records.recordType} = 'interest' then 1 else 0 end)`.as("interests"),
        travel: sql<number>`sum(case when ${records.recordType} = 'travel' then 1 else 0 end)`.as("travel"),
      })
      .from(records)
      .where(and(rightWhere, approvedFilter))
      .limit(1),
  ]);

  const left: EntityOverview = {
    entityType: opts.leftType,
    entityId: opts.leftId,
    totalRecords: Number(leftRow?.[0]?.totalRecords ?? 0),
    donations: Number(leftRow?.[0]?.donations ?? 0),
    interests: Number(leftRow?.[0]?.interests ?? 0),
    travel: Number(leftRow?.[0]?.travel ?? 0),
  };

  const right: EntityOverview = {
    entityType: opts.rightType,
    entityId: opts.rightId,
    totalRecords: Number(rightRow?.[0]?.totalRecords ?? 0),
    donations: Number(rightRow?.[0]?.donations ?? 0),
    interests: Number(rightRow?.[0]?.interests ?? 0),
    travel: Number(rightRow?.[0]?.travel ?? 0),
  };

  const shared = opts.leftType === "person" && opts.rightType === "person"
    ? await getSharedIntermediaries({
        fromType: "person",
        fromId: opts.leftId,
        toType: "person",
        toId: opts.rightId,
      })
    : { intermediaries: [] as any[] };

  return {
    left,
    right,
    sharedOrganisations: (shared.intermediaries ?? []).map((o: any) => ({
      organisationId: o.organisationId,
      organisationName: o.organisationName,
      organisationSlug: o.organisationSlug,
      evidenceBand: o.evidenceBand,
      donationCount: o.donationCount,
      interestCount: o.interestCount,
      totalAmount: o.totalAmount,
    })),
  };
}

