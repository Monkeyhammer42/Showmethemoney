/**
 * Canterbury City Council – stub scraper.
 * Replace fetch() with real HTTP/CSV; parse() with real parsing logic.
 */

import { PrismaClient } from "@prisma/client";
import type { ScraperResult } from "../base";
import { BaseCouncilScraper } from "../base";

function slug(s: string): string {
  return s.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
}

export class CanterburyScraper extends BaseCouncilScraper {
  async fetch(): Promise<unknown> {
    // Stub: in production, fetch from council website or API
    return { stub: true };
  }

  async parse(raw: unknown): Promise<ScraperResult> {
    if (typeof raw === "object" && raw !== null && "stub" in raw) {
      return {
        council: {
          name: "Canterbury City Council",
          slug: "canterbury-city",
          type: "district",
          region: "Kent",
          website: "https://www.canterbury.gov.uk",
        },
        wards: [],
        people: [],
        committees: [],
      };
    }
    return {};
  }

  protected async upsert(_result: ScraperResult): Promise<void> {
    // Stub: in production, upsert council, wards, people, committees, etc.
    return;
  }
}
