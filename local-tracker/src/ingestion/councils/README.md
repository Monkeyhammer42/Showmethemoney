# Council scrapers

To add a new council:

1. Copy `canterbury.ts` to e.g. `mycouncil.ts`.
2. Implement `fetch()` – get raw data (HTML, API, CSV).
3. Implement `parse()` – return `ScraperResult` (council, wards, people, committees, meetings, sources).
4. Implement `upsert()` – create/update records via `this.prisma`, link everything to source documents.
5. Register in `src/ingestion/index.ts`: import and run when slug matches.

Keep all data source-backed; do not frame as wrongdoing.
