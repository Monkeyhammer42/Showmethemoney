import assert from "node:assert/strict";
import test from "node:test";
import { appgOfficerExternalId, appgSupportExternalId } from "./appg-external-id.js";

test("appg officer hash is stable", () => {
  const a = appgOfficerExternalId("Health", "Jane Doe", "Chair", "2024-01-01");
  const b = appgOfficerExternalId("Health", "Jane Doe", "Chair", "2024-01-01");
  assert.equal(a, b);
  assert.equal(a.length, 40);
});

test("appg support hash differs from officer", () => {
  const o = appgOfficerExternalId("Health", "Jane Doe", "Chair", "2024-01-01");
  const s = appgSupportExternalId("Health", "Acme Ltd", "Cash", "100", "2024-01-01");
  assert.notEqual(o, s);
});
