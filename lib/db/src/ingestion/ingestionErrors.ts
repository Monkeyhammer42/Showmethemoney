import { db } from "../index.js";
import { ingestionErrors } from "../schema/index.js";

export type IngestionErrorInput = {
  runId?: number | null;
  sourceId?: number | null;
  rawRowId?: number | null;
  recordReference?: string | null;
  errorType: string;
  severity?: "info" | "warning" | "error";
  message?: string | null;
  payloadSnapshot?: string | null;
};

export async function insertIngestionStructuredError(input: IngestionErrorInput): Promise<void> {
  await db.insert(ingestionErrors).values({
    runId: input.runId ?? null,
    sourceId: input.sourceId ?? null,
    rawRowId: input.rawRowId ?? null,
    recordReference: input.recordReference ?? null,
    errorType: input.errorType,
    severity: input.severity ?? "error",
    message: input.message ?? null,
    payloadSnapshot: input.payloadSnapshot ?? null,
  });
}
