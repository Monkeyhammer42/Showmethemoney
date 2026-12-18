import { db } from "../index";
import { sql } from "drizzle-orm";

const REVIEW_LABELS: Record<string, string> = {
  auto_ingested: "From official register — not individually reviewed",
  human_checked: "Reviewed by a person",
  corrected: "Corrected after review",
};

const DIRECTNESS_LABELS: Record<string, string> = {
  direct: "Verified (official record)",
  inferred: "Inferred link",
};

export type ExportRow = {
  recordId: number;
  date: string | null;
  recordType: string;
  title: string;
  amountGbp: string | null;
  linkedPersonOrOrganisation: string;
  publicationStatus: string;
  linkType: string;
  sourceName: string;
  sourceUrl: string | null;
  registerReference: string | null;
  recordPagePath: string;
};

type Row = {
  id: number;
  date: unknown;
  record_type: string;
  title: string;
  amount: string | null;
  review_status: string;
  directness: string;
  source_name: string;
  source_url: string | null;
  person_name: string | null;
  org_name: string | null;
  recipient_org_name: string | null;
  ec_ref: string | null;
};

function toExport(r: Row, perspective: "person" | "organisation", selfName: string): ExportRow {
  const names = (
    perspective === "person"
      ? [r.org_name, r.recipient_org_name]
      : [r.person_name, r.org_name, r.recipient_org_name]
  ).filter((n) => n && n !== selfName);
  const d = r.date ? new Date(String(r.date)) : null;
  return {
    recordId: r.id,
    date: d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : null,
    recordType: r.record_type,
    title: r.title,
    amountGbp: r.amount,
    linkedPersonOrOrganisation: names.join("; "),
    publicationStatus: REVIEW_LABELS[r.review_status] ?? r.review_status,
    linkType: DIRECTNESS_LABELS[r.directness] ?? r.directness,
    sourceName: r.source_name,
    sourceUrl: r.source_url,
    registerReference: r.ec_ref,
    recordPagePath: `/records/${r.id}`,
  };
}

const MAX_EXPORT_ROWS = 20000;

const SELECT = sql`
  select r.id, r.date, r.record_type::text as record_type, r.title, r.amount::text as amount,
         r.review_status::text as review_status, r.directness::text as directness,
         s.name as source_name, s.url as source_url, r.ec_ref,
         p.name as person_name, o.name as org_name, ro.name as recipient_org_name
    from records r
    join sources s on s.id = r.source_id
    left join people p on p.id = r.person_id
    left join organisations o on o.id = r.organisation_id
    left join organisations ro on ro.id = r.recipient_organisation_id`;

const PUBLIC = sql`r.review_status in ('auto_ingested', 'human_checked', 'corrected')`;

/** Every published record linked to a person, for spreadsheet download. */
export async function getPersonExportRows(slug: string): Promise<{ name: string; rows: ExportRow[] } | null> {
  const p = await db.execute(sql`select id, name from people where slug = ${slug} limit 1`);
  const person = p.rows[0] as { id: number; name: string } | undefined;
  if (!person) return null;
  const res = await db.execute(sql`${SELECT}
    where r.person_id = ${person.id} and ${PUBLIC}
    order by r.date desc nulls last, r.id desc limit ${MAX_EXPORT_ROWS}`);
  return { name: person.name, rows: (res.rows as Row[]).map((r) => toExport(r, "person", person.name)) };
}

/** Every published record linked to an organisation (as donor, recipient or other link). */
export async function getOrganisationExportRows(slug: string): Promise<{ name: string; rows: ExportRow[] } | null> {
  const o = await db.execute(sql`select id, name from organisations where slug = ${slug} limit 1`);
  const org = o.rows[0] as { id: number; name: string } | undefined;
  if (!org) return null;
  const res = await db.execute(sql`${SELECT}
    where (r.organisation_id = ${org.id} or r.recipient_organisation_id = ${org.id}) and ${PUBLIC}
    order by r.date desc nulls last, r.id desc limit ${MAX_EXPORT_ROWS}`);
  return { name: org.name, rows: (res.rows as Row[]).map((r) => toExport(r, "organisation", org.name)) };
}

/** Turns rows into CSV text (RFC 4180 quoting; guards against spreadsheet formula injection). */
export function exportRowsToCsv(rows: ExportRow[], siteOrigin: string): string {
  const header = [
    "Date",
    "Record type",
    "Title",
    "Amount (GBP)",
    "Linked to",
    "Publication status",
    "Link type",
    "Source",
    "Source URL",
    "Register reference",
    "Record page",
  ];
  const cell = (v: unknown): string => {
    let s = v == null ? "" : String(v);
    // Stop spreadsheet apps treating text as a formula.
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [header.map(cell).join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.date,
        r.recordType,
        r.title,
        r.amountGbp,
        r.linkedPersonOrOrganisation,
        r.publicationStatus,
        r.linkType,
        r.sourceName,
        r.sourceUrl,
        r.registerReference,
        `${siteOrigin}${r.recordPagePath}`,
      ]
        .map(cell)
        .join(","),
    );
  }
  // Leading BOM so Excel opens £ signs and accents correctly.
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

export type WhatsNewItem = {
  id: number;
  title: string;
  recordType: string;
  date: string | null;
  addedAt: string;
  amount: string | null;
  reviewStatus: string;
  directness: string;
  sourceName: string;
  entityName: string | null;
  entitySlug: string | null;
  entityType: "person" | "organisation" | "appg" | null;
};

/** Published records added in the last `days` days, newest first (by when we added them). */
export async function getWhatsNew(opts: { days: number; recordType?: string; page: number; limit: number }): Promise<{
  items: WhatsNewItem[];
  total: number;
  since: string;
  counts: { records: number; people: number; organisations: number; roles: number };
}> {
  const days = Math.min(Math.max(Math.floor(opts.days), 1), 90);
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const typeCond = opts.recordType ? sql`and r.record_type::text = ${opts.recordType}` : sql``;
  const offset = (opts.page - 1) * opts.limit;

  const [rowsRes, totalRes, countsRes] = await Promise.all([
    db.execute(sql`
      select r.id, r.title, r.record_type::text as record_type, r.date, r.created_at, r.amount::text as amount,
             r.review_status::text as review_status, r.directness::text as directness, s.name as source_name,
             coalesce(p.name, ro.name, o.name, a.name) as entity_name,
             coalesce(p.slug, ro.slug, o.slug, a.slug) as entity_slug,
             case when p.id is not null then 'person'
                  when ro.id is not null or o.id is not null then 'organisation'
                  when a.id is not null then 'appg' end as entity_type
        from records r
        join sources s on s.id = r.source_id
        left join people p on p.id = r.person_id
        left join organisations ro on ro.id = r.recipient_organisation_id
        left join organisations o on o.id = r.organisation_id
        left join appgs a on a.id = r.appg_id
       where r.created_at >= ${since} and ${PUBLIC} ${typeCond}
       order by r.created_at desc, r.id desc
       limit ${opts.limit} offset ${offset}`),
    db.execute(sql`select count(*)::int as n from records r where r.created_at >= ${since} and ${PUBLIC} ${typeCond}`),
    db.execute(sql`select
        (select count(*)::int from records r where r.created_at >= ${since} and ${PUBLIC}) as records,
        (select count(*)::int from people where created_at >= ${since}) as people,
        (select count(*)::int from organisations where created_at >= ${since}) as organisations,
        (select count(*)::int from person_roles where created_at >= ${since}) as roles`),
  ]);

  type R = {
    id: number; title: string; record_type: string; date: unknown; created_at: unknown; amount: string | null;
    review_status: string; directness: string; source_name: string; entity_name: string | null;
    entity_slug: string | null; entity_type: WhatsNewItem["entityType"];
  };
  const isoOrNull = (v: unknown) => {
    if (v == null) return null;
    const d = new Date(String(v));
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  };
  const c = countsRes.rows[0] as { records: number; people: number; organisations: number; roles: number };
  return {
    since: since.toISOString(),
    total: Number((totalRes.rows[0] as { n: number }).n),
    counts: {
      records: Number(c.records),
      people: Number(c.people),
      organisations: Number(c.organisations),
      roles: Number(c.roles),
    },
    items: (rowsRes.rows as R[]).map((r) => ({
      id: r.id,
      title: r.title,
      recordType: r.record_type,
      date: isoOrNull(r.date),
      addedAt: isoOrNull(r.created_at) ?? "",
      amount: r.amount,
      reviewStatus: r.review_status,
      directness: r.directness,
      sourceName: r.source_name,
      entityName: r.entity_name,
      entitySlug: r.entity_slug,
      entityType: r.entity_type,
    })),
  };
}

/** Finds our profile for a Parliament member id (used by the postcode lookup). */
export async function getPersonByParliamentId(parliamentMemberId: number): Promise<{ slug: string; name: string } | null> {
  const res = await db.execute(
    sql`select slug, name from people where parliament_member_id = ${parliamentMemberId} limit 1`,
  );
  return (res.rows[0] as { slug: string; name: string } | undefined) ?? null;
}
