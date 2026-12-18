import { db } from "../index";
import { records } from "../schema/records";
import { sources } from "../schema/sources";
import { people } from "../schema/people";
import { organisations } from "../schema/organisations";
import { appgs } from "../schema/appgs";
import { eq, and, desc, inArray, sql, isNotNull, or, gte, lte } from "drizzle-orm";
import { APPROVED_STATUSES } from "./records";

type EntityType = "person" | "organisation" | "appg";

function entityKey(type: EntityType, id: number) {
  return `${type}:${id}`;
}

type EntityMeta = { name: string; slug: string | null };

async function fetchEntityMeta(nodes: Array<{ entityType: EntityType; entityId: number }>) {
  const byType = nodes.reduce<Record<EntityType, number[]>>(
    (acc, n) => {
      acc[n.entityType] = acc[n.entityType] ?? [];
      acc[n.entityType].push(n.entityId);
      return acc;
    },
    { person: [], organisation: [], appg: [] },
  );

  const out = new Map<string, EntityMeta>();

  for (const [type, ids] of Object.entries(byType) as Array<[EntityType, number[]]>) {
    if (!ids.length) continue;
    if (type === "person") {
      const rows = await db
        .select({ id: people.id, name: people.name, slug: people.slug })
        .from(people)
        .where(inArray(people.id, ids));
      for (const r of rows) out.set(entityKey("person", r.id), { name: r.name, slug: r.slug });
    } else if (type === "organisation") {
      const rows = await db
        .select({ id: organisations.id, name: organisations.name, slug: organisations.slug })
        .from(organisations)
        .where(inArray(organisations.id, ids));
      for (const r of rows)
        out.set(entityKey("organisation", r.id), { name: r.name, slug: r.slug });
    } else {
      const rows = await db
        .select({ id: appgs.id, name: appgs.name, slug: appgs.slug })
        .from(appgs)
        .where(inArray(appgs.id, ids));
      for (const r of rows) out.set(entityKey("appg", r.id), { name: r.name, slug: r.slug });
    }
  }

  return out;
}

/** Per-entity totals for pie charts. Donations split by direction: person gives, org receives. */
async function fetchEntityFinancialStats(
  nodeRefs: Array<{ entityType: EntityType; entityId: number }>
): Promise<Map<string, { donated: number; received: number; interests: number; travel: number }>> {
  const out = new Map<string, { donated: number; received: number; interests: number; travel: number }>();
  for (const n of nodeRefs) {
    const key = entityKey(n.entityType, n.entityId);
    const matchCol =
      n.entityType === "person"
        ? records.personId
        : n.entityType === "organisation"
          ? records.organisationId
          : records.appgId;

    const rows = await db
      .select({
        recordType: records.recordType,
        amount: records.amount,
      })
      .from(records)
      .where(
        and(
          n.entityType === "organisation"
            ? or(eq(records.organisationId, n.entityId), eq(records.recipientOrganisationId, n.entityId))
            : eq(matchCol, n.entityId),
          inArray(records.recordType, ["donation", "interest", "travel"]),
          inArray(records.reviewStatus, APPROVED_STATUSES),
        ),
      );

    let donated = 0;
    let received = 0;
    let interests = 0;
    let travel = 0;
    for (const r of rows) {
      const amt = r.amount != null ? parseFloat(String(r.amount).replace(/[^0-9.-]/g, "")) : 0;
      if (!Number.isFinite(amt)) continue;
      if (r.recordType === "donation") {
        if (n.entityType === "person") donated += amt;
        else received += amt;
      } else if (r.recordType === "interest") interests += amt;
      else if (r.recordType === "travel") travel += amt;
    }
    out.set(key, { donated, received, interests, travel });
  }
  return out;
}

type OutgoingEdge = {
  relationType: string;
  label: string | null;
  directness: string;
  confidenceBand: string;
  reviewStatus: string;
  targetEntityId: number;
  targetEntityType: EntityType;
  recordId: number;
  recordTitle: string;
  recordDate: string | null;
  sourceId: number;
  sourceName: string;
  amount: string | null;
};

type DateFilter = { dateFrom?: string; dateTo?: string };

function dateFilterConditions(filter?: DateFilter) {
  const conds: ReturnType<typeof and>[] = [];
  if (filter?.dateFrom) conds.push(gte(records.date, new Date(filter.dateFrom)));
  if (filter?.dateTo) conds.push(lte(records.date, new Date(filter.dateTo)));
  return conds.length > 0 ? and(...conds) : undefined;
}

/** Derive graph edges from records (donations, interests, travel, appg). Relationships table is often empty. */
async function fetchOutgoingEdges(
  fromType: EntityType,
  fromId: number,
  dateFilter?: DateFilter,
): Promise<OutgoingEdge[]> {
  const approved = inArray(records.reviewStatus, APPROVED_STATUSES);
  const dateCond = dateFilterConditions(dateFilter);
  const edges: OutgoingEdge[] = [];

  if (fromType === "person") {
    const baseWhere = and(
      eq(records.personId, fromId),
      approved,
      or(
        isNotNull(records.organisationId),
        isNotNull(records.appgId),
      ),
    );
    const rows = await db
      .select({
        recordId: records.id,
        recordTitle: records.title,
        recordDate: records.date,
        recordType: records.recordType,
        directness: records.directness,
        reviewStatus: records.reviewStatus,
        confidenceBand: records.confidenceBand,
        sourceId: sources.id,
        sourceName: sources.name,
        organisationId: records.organisationId,
        appgId: records.appgId,
        amount: records.amount,
      })
      .from(records)
      .innerJoin(sources, eq(records.sourceId, sources.id))
      .where(dateCond ? and(baseWhere, dateCond) : baseWhere)
      .limit(500);

    for (const r of rows) {
      const amt = r.amount != null ? String(r.amount) : null;
      if (r.organisationId) {
        const relType =
          r.recordType === "donation"
            ? "received_donation_from"
            : r.recordType === "interest"
              ? "has_interest_in"
              : r.recordType === "travel"
                ? "sponsored_travel_for"
                : "associated_with";
        edges.push({
          relationType: relType,
          label: r.recordTitle,
          directness: String(r.directness),
          confidenceBand: String(r.confidenceBand),
          reviewStatus: String(r.reviewStatus),
          targetEntityId: r.organisationId,
          targetEntityType: "organisation",
          recordId: r.recordId,
          recordTitle: r.recordTitle,
          recordDate: r.recordDate ? new Date(r.recordDate).toISOString() : null,
          sourceId: r.sourceId,
          sourceName: r.sourceName,
          amount: amt,
        });
      }
      if (r.appgId) {
        edges.push({
          relationType: "supports_appg",
          label: r.recordTitle,
          directness: String(r.directness),
          confidenceBand: String(r.confidenceBand),
          reviewStatus: String(r.reviewStatus),
          targetEntityId: r.appgId,
          targetEntityType: "appg",
          recordId: r.recordId,
          recordTitle: r.recordTitle,
          recordDate: r.recordDate ? new Date(r.recordDate).toISOString() : null,
          sourceId: r.sourceId,
          sourceName: r.sourceName,
          amount: amt,
        });
      }
    }
  } else if (fromType === "organisation") {
    const baseWhere = and(
      eq(records.organisationId, fromId),
      approved,
      or(isNotNull(records.personId), isNotNull(records.appgId)),
    );
    const rows = await db
      .select({
        recordId: records.id,
        recordTitle: records.title,
        recordDate: records.date,
        recordType: records.recordType,
        directness: records.directness,
        reviewStatus: records.reviewStatus,
        confidenceBand: records.confidenceBand,
        sourceId: sources.id,
        sourceName: sources.name,
        personId: records.personId,
        appgId: records.appgId,
        amount: records.amount,
      })
      .from(records)
      .innerJoin(sources, eq(records.sourceId, sources.id))
      .where(dateCond ? and(baseWhere, dateCond) : baseWhere)
      .limit(500);

    for (const r of rows) {
      const amt = r.amount != null ? String(r.amount) : null;
      if (r.personId) {
        const relType =
          r.recordType === "donation"
            ? "donated_to"
            : r.recordType === "interest"
              ? "has_interest_in"
              : r.recordType === "travel"
                ? "sponsored_travel_for"
                : "associated_with";
        edges.push({
          relationType: relType,
          label: r.recordTitle,
          directness: String(r.directness),
          confidenceBand: String(r.confidenceBand),
          reviewStatus: String(r.reviewStatus),
          targetEntityId: r.personId,
          targetEntityType: "person",
          recordId: r.recordId,
          recordTitle: r.recordTitle,
          recordDate: r.recordDate ? new Date(r.recordDate).toISOString() : null,
          sourceId: r.sourceId,
          sourceName: r.sourceName,
          amount: amt,
        });
      }
      if (r.appgId) {
        edges.push({
          relationType: "associated_with",
          label: r.recordTitle,
          directness: String(r.directness),
          confidenceBand: String(r.confidenceBand),
          reviewStatus: String(r.reviewStatus),
          targetEntityId: r.appgId,
          targetEntityType: "appg",
          recordId: r.recordId,
          recordTitle: r.recordTitle,
          recordDate: r.recordDate ? new Date(r.recordDate).toISOString() : null,
          sourceId: r.sourceId,
          sourceName: r.sourceName,
          amount: amt,
        });
      }
    }

    // Organisation ↔ organisation donations (e.g. a company donating to a political party).
    const orgOrgWhere = and(
      eq(records.recordType, "donation"),
      approved,
      or(
        and(eq(records.organisationId, fromId), isNotNull(records.recipientOrganisationId)),
        eq(records.recipientOrganisationId, fromId),
      ),
    );
    const orgOrgRows = await db
      .select({
        recordId: records.id,
        recordTitle: records.title,
        recordDate: records.date,
        directness: records.directness,
        reviewStatus: records.reviewStatus,
        confidenceBand: records.confidenceBand,
        sourceId: sources.id,
        sourceName: sources.name,
        organisationId: records.organisationId,
        recipientOrganisationId: records.recipientOrganisationId,
        amount: records.amount,
      })
      .from(records)
      .innerJoin(sources, eq(records.sourceId, sources.id))
      .where(dateCond ? and(orgOrgWhere, dateCond) : orgOrgWhere)
      .limit(500);
    for (const r of orgOrgRows) {
      const isDonor = r.organisationId === fromId;
      const otherId = isDonor ? r.recipientOrganisationId : r.organisationId;
      if (!otherId || otherId === fromId) continue;
      edges.push({
        relationType: isDonor ? "donated_to" : "received_donation_from",
        label: r.recordTitle,
        directness: String(r.directness),
        confidenceBand: String(r.confidenceBand),
        reviewStatus: String(r.reviewStatus),
        targetEntityId: otherId,
        targetEntityType: "organisation",
        recordId: r.recordId,
        recordTitle: r.recordTitle,
        recordDate: r.recordDate ? new Date(r.recordDate).toISOString() : null,
        sourceId: r.sourceId,
        sourceName: r.sourceName,
        amount: r.amount != null ? String(r.amount) : null,
      });
    }
  } else {
    const baseWhere = and(
      eq(records.appgId, fromId),
      approved,
      or(isNotNull(records.personId), isNotNull(records.organisationId)),
    );
    const rows = await db
      .select({
        recordId: records.id,
        recordTitle: records.title,
        recordDate: records.date,
        recordType: records.recordType,
        directness: records.directness,
        reviewStatus: records.reviewStatus,
        confidenceBand: records.confidenceBand,
        sourceId: sources.id,
        sourceName: sources.name,
        personId: records.personId,
        organisationId: records.organisationId,
        amount: records.amount,
      })
      .from(records)
      .innerJoin(sources, eq(records.sourceId, sources.id))
      .where(dateCond ? and(baseWhere, dateCond) : baseWhere)
      .limit(500);

    for (const r of rows) {
      const amt = r.amount != null ? String(r.amount) : null;
      if (r.personId) {
        edges.push({
          relationType: "supports_appg",
          label: r.recordTitle,
          directness: String(r.directness),
          confidenceBand: String(r.confidenceBand),
          reviewStatus: String(r.reviewStatus),
          targetEntityId: r.personId,
          targetEntityType: "person",
          recordId: r.recordId,
          recordTitle: r.recordTitle,
          recordDate: r.recordDate ? new Date(r.recordDate).toISOString() : null,
          sourceId: r.sourceId,
          sourceName: r.sourceName,
          amount: amt,
        });
      }
      if (r.organisationId) {
        edges.push({
          relationType: "associated_with",
          label: r.recordTitle,
          directness: String(r.directness),
          confidenceBand: String(r.confidenceBand),
          reviewStatus: String(r.reviewStatus),
          targetEntityId: r.organisationId,
          targetEntityType: "organisation",
          recordId: r.recordId,
          recordTitle: r.recordTitle,
          recordDate: r.recordDate ? new Date(r.recordDate).toISOString() : null,
          sourceId: r.sourceId,
          sourceName: r.sourceName,
          amount: amt,
        });
      }
    }
  }

  return edges;
}

export type GraphPathEdge = {
  from: { entityType: EntityType; entityId: number };
  to: { entityType: EntityType; entityId: number };
  relationType: string;
  label: string | null;
  directness: string;
  confidenceBand: string;
  reviewStatus: string;
  recordId: number;
  recordTitle: string;
  recordDate: string | null;
  sourceId: number;
  sourceName: string;
  amount: string | null;
};

/** All record-backed edges from `from` → `to` (same hop, parallel evidence). */
async function fetchAllEdgesBetween(
  fromType: EntityType,
  fromId: number,
  toType: EntityType,
  toId: number,
  dateFilter?: DateFilter,
): Promise<GraphPathEdge[]> {
  const outgoing = await fetchOutgoingEdges(fromType, fromId, dateFilter);
  const rows: GraphPathEdge[] = [];
  for (const e of outgoing) {
    if (e.targetEntityType !== toType || e.targetEntityId !== toId) continue;
    rows.push({
      from: { entityType: fromType, entityId: fromId },
      to: { entityType: toType, entityId: toId },
      relationType: String(e.relationType),
      label: e.label ? String(e.label) : null,
      directness: String(e.directness),
      confidenceBand: String(e.confidenceBand),
      reviewStatus: String(e.reviewStatus),
      recordId: e.recordId as number,
      recordTitle: String(e.recordTitle),
      recordDate: e.recordDate ? new Date(e.recordDate).toISOString() : null,
      sourceId: e.sourceId as number,
      sourceName: String(e.sourceName),
      amount: e.amount ?? null,
    });
  }
  rows.sort((a, b) => {
    const ta = a.recordDate ? new Date(a.recordDate).getTime() : 0;
    const tb = b.recordDate ? new Date(b.recordDate).getTime() : 0;
    if (tb !== ta) return tb - ta;
    return b.recordId - a.recordId;
  });
  return rows;
}

export type GraphPathResponse = {
  from: { entityType: EntityType; entityId: number };
  to: { entityType: EntityType; entityId: number };
  maxDepth: number;
  path: null | {
    nodes: Array<{
      entityType: EntityType;
      entityId: number;
      name: string;
      slug: string | null;
      donated?: number;
      received?: number;
      interests?: number;
      travel?: number;
    }>;
    edges: GraphPathEdge[];
  };
};

export async function getGraphPath(opts: {
  fromType: EntityType;
  fromId: number;
  toType: EntityType;
  toId: number;
  maxDepth: number;
  dateFrom?: string;
  dateTo?: string;
}) {
  const maxDepth = Math.max(1, opts.maxDepth);

  type QueueItem = {
    nodeType: EntityType;
    nodeId: number;
    depth: number;
    edges: GraphPathResponse["path"] extends null ? never : NonNullable<GraphPathResponse["path"]>["edges"];
  };

  const visitedDepth = new Map<string, number>();
  const q: QueueItem[] = [
    {
      nodeType: opts.fromType,
      nodeId: opts.fromId,
      depth: 0,
      edges: [],
    } as any,
  ];
  visitedDepth.set(entityKey(opts.fromType, opts.fromId), 0);

  let bestPathEdges: NonNullable<GraphPathResponse["path"]>["edges"] | null = null;

  while (q.length) {
    // BFS queue
    const cur = q.shift()!;
    if (cur.depth > maxDepth) continue;

    if (cur.nodeType === opts.toType && cur.nodeId === opts.toId) {
      bestPathEdges = cur.edges;
      break;
    }

    if (cur.depth === maxDepth) continue;

    const outgoing = await fetchOutgoingEdges(cur.nodeType, cur.nodeId, {
      dateFrom: opts.dateFrom,
      dateTo: opts.dateTo,
    });

    for (const e of outgoing) {
      const nextType = e.targetEntityType as EntityType;
      const nextId = e.targetEntityId as number;
      const nextDepth = cur.depth + 1;
      const nextKey = entityKey(nextType, nextId);

      const prevDepth = visitedDepth.get(nextKey);
      if (prevDepth != null && prevDepth <= nextDepth) continue;
      visitedDepth.set(nextKey, nextDepth);

      const nextEdge = {
        from: { entityType: cur.nodeType, entityId: cur.nodeId },
        to: { entityType: nextType, entityId: nextId },
        relationType: String(e.relationType),
        label: e.label ? String(e.label) : null,
        directness: String(e.directness),
        confidenceBand: String(e.confidenceBand),
        reviewStatus: String(e.reviewStatus),
        recordId: e.recordId as number,
        recordTitle: String(e.recordTitle),
        recordDate: e.recordDate ? new Date(e.recordDate).toISOString() : null,
        sourceId: e.sourceId as number,
        sourceName: String(e.sourceName),
        amount: e.amount ?? null,
      };

      q.push({
        nodeType: nextType,
        nodeId: nextId,
        depth: nextDepth,
        edges: [...cur.edges, nextEdge] as any,
      });
    }
  }

  if (!bestPathEdges) {
    return {
      from: { entityType: opts.fromType, entityId: opts.fromId },
      to: { entityType: opts.toType, entityId: opts.toId },
      maxDepth,
      path: null,
    };
  }

  /** BFS picks one record per hop; include every approved record for each hop (parallel links). */
  const dateFilterOpts: DateFilter = { dateFrom: opts.dateFrom, dateTo: opts.dateTo };
  const expandedPathEdges: GraphPathEdge[] = [];
  for (const hop of bestPathEdges) {
    const parallel = await fetchAllEdgesBetween(
      hop.from.entityType,
      hop.from.entityId,
      hop.to.entityType,
      hop.to.entityId,
      dateFilterOpts,
    );
    expandedPathEdges.push(...(parallel.length > 0 ? parallel : [hop]));
  }

  const nodeList: Array<{ entityType: EntityType; entityId: number }> = [];
  nodeList.push({ entityType: opts.fromType, entityId: opts.fromId });
  for (const edge of bestPathEdges) nodeList.push(edge.to);

  const uniqueNodes: Array<{ entityType: EntityType; entityId: number }> = [];
  const seen = new Set<string>();
  for (const n of nodeList) {
    const k = entityKey(n.entityType, n.entityId);
    if (seen.has(k)) continue;
    seen.add(k);
    uniqueNodes.push(n);
  }

  const [meta, financialStats] = await Promise.all([
    fetchEntityMeta(uniqueNodes),
    fetchEntityFinancialStats(uniqueNodes),
  ]);

  return {
    from: { entityType: opts.fromType, entityId: opts.fromId },
    to: { entityType: opts.toType, entityId: opts.toId },
    maxDepth,
    path: {
      nodes: nodeList.map((n) => {
        const k = entityKey(n.entityType, n.entityId);
        const m = meta.get(k);
        const stats = financialStats.get(k);
        return {
          entityType: n.entityType,
          entityId: n.entityId,
          name: m?.name ?? `${n.entityType} #${n.entityId}`,
          slug: m?.slug ?? null,
          donated: stats?.donated ?? 0,
          received: stats?.received ?? 0,
          interests: stats?.interests ?? 0,
          travel: stats?.travel ?? 0,
        };
      }),
      edges: expandedPathEdges,
    },
  };
}

export async function getSharedIntermediaries(opts: {
  fromType: EntityType;
  fromId: number;
  toType: EntityType;
  toId: number;
}) {
  // v1: only implemented for person-person connections (shared orgs).
  if (opts.fromType !== "person" || opts.toType !== "person") {
    return { from: opts.fromType, to: opts.toType, intermediaries: [] as any[] };
  }

  const personIds = [opts.fromId, opts.toId];

  const rows = await db
    .select({
      organisationId: organisations.id,
      organisationName: organisations.name,
      organisationSlug: organisations.slug,
      connectedPeopleCount: sql<number>`count(distinct ${records.personId})`.as("connectedPeopleCount"),
      donationCount: sql<number>`sum(case when ${records.recordType} = 'donation' then 1 else 0 end)`.as("donationCount"),
      interestCount: sql<number>`sum(case when ${records.recordType} = 'interest' then 1 else 0 end)`.as("interestCount"),
      totalAmount: sql<string>`
        coalesce(
          sum(case when ${records.recordType} = 'donation' then ${records.amount} else 0 end),
          0
        )::text
      `.as("totalAmount"),
      evidenceHighCount: sql<number>`sum(case when ${records.confidenceBand} = 'high' and ${records.directness} = 'direct' then 1 else 0 end)`.as(
        "evidenceHighCount",
      ),
      evidenceMediumCount: sql<number>`
        sum(
          case
            when (${records.confidenceBand} = 'medium' and ${records.directness} = 'direct') or
                 (${records.confidenceBand} = 'high' and ${records.directness} = 'inferred')
            then 1
            else 0
          end
        )
      `.as("evidenceMediumCount"),
    })
    .from(records)
    .innerJoin(organisations, eq(records.organisationId, organisations.id))
    .where(
      and(
        inArray(records.personId, personIds),
        inArray(records.recordType, ["donation", "interest"]),
        isNotNull(records.organisationId),
        inArray(records.reviewStatus, APPROVED_STATUSES),
      ),
    )
    .groupBy(organisations.id, organisations.name, organisations.slug)
    .having(sql`count(distinct ${records.personId}) = 2`)
    .orderBy(desc(sql`sum(case when ${records.recordType} = 'donation' then ${records.amount} else 0 end)`))
    .limit(10);

  const intermediaries = rows.map((r) => {
    const evidenceHighCount = Number((r as any).evidenceHighCount || 0);
    const evidenceMediumCount = Number((r as any).evidenceMediumCount || 0);
    const donationCount = Number((r as any).donationCount || 0);
    const interestCount = Number((r as any).interestCount || 0);
    const totalRecords = donationCount + interestCount;
    const evidenceLowCount = Math.max(0, totalRecords - evidenceHighCount - evidenceMediumCount);
    const evidenceBand: "High" | "Medium" | "Low" =
      evidenceHighCount >= evidenceMediumCount && evidenceHighCount >= evidenceLowCount
        ? "High"
        : evidenceMediumCount >= evidenceLowCount
          ? "Medium"
          : "Low";

    return {
      organisationId: r.organisationId,
      organisationName: r.organisationName,
      organisationSlug: r.organisationSlug,
      evidenceBand,
      connectedPeopleCount: r.connectedPeopleCount,
      donationCount,
      interestCount,
      totalAmount: Number(r.totalAmount || 0).toFixed(2),
    };
  });

  return { from: opts.fromId, to: opts.toId, intermediaries };
}

export type EgoGraphNode = {
  id: string;
  entityType: EntityType;
  entityId: number;
  name: string;
  slug: string | null;
  /** Money given (donations by person) */
  donated?: number;
  /** Money received (donations to org) */
  received?: number;
  /** Interests total (for pie) */
  interests?: number;
  /** Travel total (for pie) */
  travel?: number;
};

export type EgoGraphEdge = {
  source: string;
  target: string;
  relationType: string;
  label: string | null;
  directness: string;
  reviewStatus: string;
  recordId: number;
  recordTitle: string;
  recordDate: string | null;
  sourceId: number;
  sourceName: string;
  amount: string | null;
};

export type EgoGraphResponse = {
  center: { entityType: EntityType; entityId: number; name: string; slug: string | null };
  nodes: EgoGraphNode[];
  links: EgoGraphEdge[];
};

/** Get ego graph: center node + all connected nodes within depth. */
export async function getEgoGraph(opts: {
  entityType: EntityType;
  entityId: number;
  depth?: number;
  limit?: number;
  dateFrom?: string;
  dateTo?: string;
}): Promise<EgoGraphResponse> {
  const depth = Math.min(10, Math.max(1, opts.depth ?? 3));
  const limit = Math.min(2000, Math.max(50, opts.limit ?? 500));

  const nodeMap = new Map<string, EgoGraphNode>();
  const linkSet = new Set<string>();
  const links: EgoGraphEdge[] = [];

  type QueueItem = { entityType: EntityType; entityId: number; d: number };
  const q: QueueItem[] = [{ entityType: opts.entityType, entityId: opts.entityId, d: 0 }];
  const visited = new Set<string>();
  visited.add(entityKey(opts.entityType, opts.entityId));

  let totalLinks = 0;
  while (q.length && totalLinks < limit) {
    const cur = q.shift()!;
    const outgoing = await fetchOutgoingEdges(cur.entityType, cur.entityId, {
      dateFrom: opts.dateFrom,
      dateTo: opts.dateTo,
    });

    for (const e of outgoing) {
      if (totalLinks >= limit) break;
      const nextType = e.targetEntityType as EntityType;
      const nextId = e.targetEntityId as number;
      const nextKey = entityKey(nextType, nextId);
      const linkKey = `${entityKey(cur.entityType, cur.entityId)}->${nextKey}:${e.recordId}`;
      if (linkSet.has(linkKey)) continue;
      linkSet.add(linkKey);
      totalLinks++;

      links.push({
        source: entityKey(cur.entityType, cur.entityId),
        target: nextKey,
        relationType: String(e.relationType),
        label: e.label ? String(e.label) : null,
        directness: String(e.directness),
        reviewStatus: String(e.reviewStatus),
        recordId: e.recordId as number,
        recordTitle: String(e.recordTitle),
        recordDate: e.recordDate ? new Date(e.recordDate).toISOString() : null,
        sourceId: e.sourceId as number,
        sourceName: String(e.sourceName),
        amount: e.amount ?? null,
      });

      if (!visited.has(nextKey) && cur.d + 1 < depth) {
        visited.add(nextKey);
        q.push({ entityType: nextType, entityId: nextId, d: cur.d + 1 });
      }
    }
  }

  const allNodeKeys = new Set<string>();
  allNodeKeys.add(entityKey(opts.entityType, opts.entityId));
  for (const l of links) {
    allNodeKeys.add(l.source);
    allNodeKeys.add(l.target);
  }

  const nodeRefs = Array.from(allNodeKeys).map((k) => {
    const [t, idStr] = k.split(":");
    return { entityType: t as EntityType, entityId: parseInt(idStr!, 10) };
  });
  const [meta, financialStats] = await Promise.all([
    fetchEntityMeta(nodeRefs),
    fetchEntityFinancialStats(nodeRefs),
  ]);

  const nodes: EgoGraphNode[] = Array.from(allNodeKeys).map((k) => {
    const [t, idStr] = k.split(":");
    const entityType = t as EntityType;
    const entityId = parseInt(idStr!, 10);
    const m = meta.get(k);
    const stats = financialStats.get(k);
    return {
      id: k,
      entityType,
      entityId,
      name: m?.name ?? `${entityType} #${entityId}`,
      slug: m?.slug ?? null,
      donated: stats?.donated ?? 0,
      received: stats?.received ?? 0,
      interests: stats?.interests ?? 0,
      travel: stats?.travel ?? 0,
    };
  });

  const centerMeta = meta.get(entityKey(opts.entityType, opts.entityId));

  return {
    center: {
      entityType: opts.entityType,
      entityId: opts.entityId,
      name: centerMeta?.name ?? `${opts.entityType} #${opts.entityId}`,
      slug: centerMeta?.slug ?? null,
    },
    nodes,
    links,
  };
}

