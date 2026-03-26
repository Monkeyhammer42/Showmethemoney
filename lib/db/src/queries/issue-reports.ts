import { db } from "../index";
import { issueReports } from "../schema/issue-reports";
import { eq, desc, count, sql } from "drizzle-orm";

export type IssueReportSubjectType =
  | "record"
  | "person"
  | "organisation"
  | "appg"
  | "council"
  | "other";
export type IssueReportStatus = "open" | "triaged" | "resolved";
export type IssueReportSource = "user" | "admin";

export type IssueReportRow = {
  id: number;
  subjectType: string;
  subjectId: number | null;
  pageUrl: string;
  message: string;
  contactEmail: string | null;
  status: string;
  adminNotes: string | null;
  source: string;
  createdAt: string;
  updatedAt: string;
};

export async function createIssueReport(data: {
  subjectType: IssueReportSubjectType;
  subjectId?: number | null;
  pageUrl: string;
  message: string;
  contactEmail?: string | null;
  website?: string | null;
  source?: IssueReportSource;
}): Promise<{ id: number }> {
  const [row] = await db
    .insert(issueReports)
    .values({
      subjectType: data.subjectType as never,
      subjectId: data.subjectId ?? null,
      pageUrl: data.pageUrl,
      message: data.message,
      contactEmail: data.contactEmail ?? null,
      website: data.website ?? null,
      source: (data.source ?? "user") as never,
    })
    .returning({ id: issueReports.id });
  return { id: row.id };
}

export async function listIssueReportsAdmin(opts: {
  page?: number;
  limit?: number;
  status?: IssueReportStatus;
}): Promise<{ reports: IssueReportRow[]; total: number; page: number; limit: number }> {
  const page = opts.page ?? 1;
  const limit = Math.min(100, Math.max(1, opts.limit ?? 20));
  const offset = (page - 1) * limit;

  const whereClause = opts.status ? eq(issueReports.status, opts.status as never) : undefined;

  const [totalResult, rows] = await Promise.all([
    db.select({ c: count() }).from(issueReports).where(whereClause ?? sql`true`),
    db
      .select()
      .from(issueReports)
      .where(whereClause ?? sql`true`)
      .orderBy(desc(issueReports.createdAt))
      .limit(limit)
      .offset(offset),
  ]);

  return {
    reports: rows.map((r) => ({
      id: r.id,
      subjectType: r.subjectType,
      subjectId: r.subjectId,
      pageUrl: r.pageUrl,
      message: r.message,
      contactEmail: r.contactEmail,
      status: r.status,
      adminNotes: r.adminNotes,
      source: r.source,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    })),
    total: totalResult[0].c,
    page,
    limit,
  };
}

export async function updateIssueReportAdmin(
  id: number,
  patch: {
    status?: IssueReportStatus;
    adminNotes?: string | null;
  },
): Promise<boolean> {
  const [row] = await db
    .update(issueReports)
    .set({
      ...(patch.status !== undefined && { status: patch.status as never }),
      ...(patch.adminNotes !== undefined && { adminNotes: patch.adminNotes }),
      updatedAt: new Date(),
    })
    .where(eq(issueReports.id, id))
    .returning({ id: issueReports.id });
  return !!row;
}
