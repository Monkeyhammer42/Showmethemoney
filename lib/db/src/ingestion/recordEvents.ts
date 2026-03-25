import { db } from "../index.js";
import { events } from "../schema/index.js";

/** Upsert derived timeline row for a canonical record (idempotent per record + event_type). */
export async function upsertDerivedRecordEvent(opts: {
  recordId: number;
  sourceId: number;
  occurredAt?: Date | null;
  recordType: string;
}): Promise<void> {
  const occurredAt = opts.occurredAt ?? new Date();
  const metadata = { recordType: opts.recordType };

  await db
    .insert(events)
    .values({
      recordId: opts.recordId,
      sourceId: opts.sourceId,
      eventType: "canonical_record",
      occurredAt,
      metadata,
    })
    .onConflictDoUpdate({
      target: [events.recordId, events.eventType],
      set: {
        sourceId: opts.sourceId,
        occurredAt,
        metadata,
      },
    });
}
