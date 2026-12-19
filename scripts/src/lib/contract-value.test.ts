import { test } from "node:test";
import assert from "node:assert/strict";
import { contractValueNote } from "./contract-value.js";

test("framework agreement value is not counted", () => {
  const n = contractValueNote({ amount: 10_000_000_000, text: "National Framework Agreement for the Provision of Digital Enablement" });
  assert.match(n ?? "", /framework agreement/);
  assert.match(n ?? "", /£10,000,000,000/);
});
test("call-off from a framework is real spend", () => {
  assert.equal(contractValueNote({ amount: 3_334_896, method: "Call-off from a framework agreement", text: "60 MAN Base Vehicles Call-Off (RM6244) under the framework agreement" }), null);
});
test("one value shared by several suppliers is not counted", () => {
  assert.match(contractValueNote({ amount: 1_000_000_000, text: "Civil Engineering Works", suppliers: 12 }) ?? "", /12 suppliers together/);
});
test("token values are not counted", () => {
  assert.match(contractValueNote({ amount: 1, text: "Digital Decision Accelerators" }) ?? "", /token value/);
});
test("ordinary contract keeps its value", () => {
  assert.equal(contractValueNote({ amount: 30_374, method: "Open procedure", text: "Socio-legal research", suppliers: 1 }), null);
});
