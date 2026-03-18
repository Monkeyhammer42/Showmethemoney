/**
 * Base interface for council scrapers.
 * Implement fetch() and parse() for each council; use shared upsert helpers.
 */

import { PrismaClient } from "@prisma/client";

export interface ScraperResult {
  council?: { name: string; slug: string; type?: string; region?: string; website?: string };
  wards?: Array<{ name: string }>;
  people?: Array<{ name: string; party?: string; wardSlug?: string }>;
  committees?: Array<{ name: string; type?: string }>;
  meetings?: Array<{ committeeSlug: string; date: Date; title?: string; agendaUrl?: string; minutesUrl?: string }>;
  sources?: Array<{ title: string; url?: string; type: string; publishedAt?: Date; excerpt?: string }>;
}

export abstract class BaseCouncilScraper {
  constructor(protected prisma: PrismaClient, protected councilSlug: string) {}

  /** Fetch raw data (HTML, API, CSV). */
  abstract fetch(): Promise<unknown>;

  /** Parse raw data into ScraperResult. */
  abstract parse(raw: unknown): Promise<ScraperResult>;

  /** Run fetch + parse + upsert. */
  async run(): Promise<void> {
    const raw = await this.fetch();
    const result = await this.parse(raw);
    await this.upsert(result);
  }

  /** Override to implement upsert logic (create/update council, wards, etc.). */
  protected abstract upsert(result: ScraperResult): Promise<void>;
}
