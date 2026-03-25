import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { loadRmfiContract, validateRmfiInterestShape } from "./contract-check.js";
import { appgDateIso, appgOfficerExternalId } from "./appg-external-id.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(__dirname, "../../fixtures");

type InterestsApiEnvelope = {
  items?: Array<Record<string, unknown>>;
};

test("RMFI fixture: real API snapshot has required fields and stable interest ids", () => {
  const raw = readFileSync(join(fixturesDir, "rmfi/interests-api-sample.json"), "utf8");
  const payload = JSON.parse(raw) as InterestsApiEnvelope;
  assert.ok(payload.items && payload.items.length >= 2, "expected at least 2 interests from fixture");
  const contract = loadRmfiContract();
  for (const item of payload.items!) {
    const missing = validateRmfiInterestShape(item, contract);
    assert.deepEqual(
      missing,
      [],
      `contract required fields missing for interest id=${String(item.id)}: ${missing.join(", ")}`,
    );
    assert.equal(typeof item.id, "number");
    assert.ok((item.id as number) > 0);
  }
  assert.equal(payload.items[0].id, 14821);
  assert.equal(payload.items[1].id, 14820);
});

test("APPG fixture: real API-shaped interest yields stable appg_entry_v1 hash", () => {
  const raw = readFileSync(join(fixturesDir, "appg/interest-appg-parseable-sample.json"), "utf8");
  const interest = JSON.parse(raw) as {
    id: number;
    summary: string;
    registrationDate?: string;
    member?: { nameDisplayAs?: string | null };
  };
  assert.equal(interest.id, 14820);
  assert.match(interest.summary, /All-Party Parliamentary Group on Azerbaijan/i);
  const memberName = interest.member?.nameDisplayAs?.trim() ?? "";
  assert.equal(memberName, "Tom Tugendhat");
  const dateIso = appgDateIso(
    interest.registrationDate ? new Date(interest.registrationDate) : null,
  );
  const hash = appgOfficerExternalId("Azerbaijan", memberName, "Chair", dateIso);
  assert.equal(hash.length, 40);
  assert.equal(hash, "62bdd3fcb7e18324d82707288325c88c3a3a74d3");
});
