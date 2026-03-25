# Parsing Remediation File List

Use this list when we revisit parsing issues later.

## APPG / RMFI parsing
- `scripts/src/importers/appg-register.ts`
- `scripts/src/reprocess-appg.ts`
- `scripts/src/importers/rmfi.ts`
- `scripts/src/lib/rmfi-api-parse.ts` (shared RMFI API parsing + skip classification)
- `scripts/src/reprocess-rmfi.ts`

## Electoral Commission donor assignment
- `lib/db/src/ingestion/electoralCommissionIngest.ts`
- `scripts/src/reprocess-electoral-commission.ts`
- `scripts/src/cleanup-ec-individual-donor-organisations.ts`

## Query/UI surfaces where bad parsing is visible
- `lib/db/src/queries/search.ts`
- `lib/db/src/queries/appgs.ts`
- `artifacts/web/src/pages/AppgProfile.tsx`
- `artifacts/web/src/pages/Search.tsx`

## Validation/reporting helpers
- `scripts/src/import-report.ts`
- `scripts/src/import-assessment.ts` (JSONL export of uncategorised RMFI rows, EC failures, APPG keyword hints)
- `docs/FULL_IMPORT_RUNBOOK.md`

