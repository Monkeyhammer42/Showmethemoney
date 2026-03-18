/**
 * Run all council scrapers or a single one by slug.
 * Usage: pnpm ingest [councilSlug]
 */

import { PrismaClient } from "@prisma/client";
import { CanterburyScraper } from "./councils/canterbury";

const prisma = new PrismaClient();

async function main() {
  const slug = process.argv[2];
  if (slug) {
    if (slug === "canterbury-city") {
      const scraper = new CanterburyScraper(prisma, slug);
      await scraper.run();
      console.log("Ingestion complete: canterbury-city");
    } else {
      console.error("Unknown council:", slug);
      process.exit(1);
    }
  } else {
    console.log("Running all scrapers...");
    const scraper = new CanterburyScraper(prisma, "canterbury-city");
    await scraper.run();
    console.log("Ingestion complete.");
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch((e) => {
    console.error(e);
    prisma.$disconnect();
    process.exit(1);
  });
