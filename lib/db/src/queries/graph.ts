import { db } from "../index";
import { relationships } from "../schema/relationships";
import { records } from "../schema/records";
import { sources } from "../schema/sources";
import { people } from "../schema/people";
import { organisations } from "../schema/organisations";
import { appgs } from "../schema/appgs";
import { eq, and, desc, inArray, sql, isNotNull } from "drizzle-orm";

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

async function fetchOutgoingEdges(fromType: EntityType, fromId: number) {
  // Only include evidence-backed edges (relationships that point at a canonical record).
  return db
    .select({
      relationType: relationships.relationType,
      label: relationships.label,
      directness: relationships.directness,
      confidenceBand: relationships.confidenceBand,
      reviewStatus: relationships.reviewStatus,
      targetEntityId: relationships.targetEntityId,
      targetEntityType: relationships.targetEntityType,
      recordId: relationships.recordId,
      recordTitle: records.title,
      recordDate: records.date,
      sourceId: relationships.sourceId,
      sourceName: sources.name,
    })
    .from(relationships)
    .innerJoin(sources, eq(relationships.sourceId, sources.id))
    .innerJoin(records, eq(relationships.recordId, records.id))
    .where(
      and(
        eq(relationships.sourceEntityType, fromType as any),
        eq(relationships.sourceEntityId, fromId),
        isNotNull(relationships.recordId),
      ),
    );
}

export type GraphPathResponse = {
  from: { entityType: EntityType; entityId: number };
  to: { entityType: EntityType; entityId: number };
  maxDepth: number;
  path: null | {
    nodes: Array<{ entityType: EntityType; entityId: number; name: string; slug: string | null }>;
    edges: Array<{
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
    }>;
  };
};

export async function getGraphPath(opts: {
  fromType: EntityType;
  fromId: number;
  toType: EntityType;
  toId: number;
  maxDepth: number;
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

    const outgoing = await fetchOutgoingEdges(cur.nodeType, cur.nodeId);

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

  const meta = await fetchEntityMeta(uniqueNodes);

  return {
    from: { entityType: opts.fromType, entityId: opts.fromId },
    to: { entityType: opts.toType, entityId: opts.toId },
    maxDepth,
    path: {
      nodes: nodeList.map((n) => {
        const m = meta.get(entityKey(n.entityType, n.entityId));
        return {
          entityType: n.entityType,
          entityId: n.entityId,
          name: m?.name ?? `${n.entityType} #${n.entityId}`,
          slug: m?.slug ?? null,
        };
      }),
      edges: bestPathEdges,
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

