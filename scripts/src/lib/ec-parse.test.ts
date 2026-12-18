import assert from "node:assert/strict";
import test from "node:test";
import { parseCSV, isIndividualRecipient } from "@workspace/db/ingestion/ecParse";

test("parseCSV keeps quoted multi-line values in one row", () => {
  const text = '\uFEFFECRef,DonorName,Value\r\nC1,"Trade\r\nUnion","£1,000.00"\r\nC2,"Say ""hi""",5\n';
  const rows = parseCSV(text);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { ECRef: "C1", DonorName: "Trade Union", Value: "£1,000.00" });
  assert.equal(rows[1].DonorName, 'Say "hi"');
});

test("parseCSV ignores blank lines and returns [] without data rows", () => {
  assert.deepEqual(parseCSV("a,b\n\n"), []);
  assert.equal(parseCSV("a,b\n1,2\n\n3,4").length, 2);
});

test("isIndividualRecipient: parties and associations are organisations", () => {
  assert.equal(isIndividualRecipient("Political Party", ""), false);
  assert.equal(isIndividualRecipient("Third Party", ""), false);
  assert.equal(isIndividualRecipient("Regulated Donee", "Members Association"), false);
  assert.equal(isIndividualRecipient("Regulated Donee", "MP - Member of Parliament"), true);
  assert.equal(isIndividualRecipient("Regulated Donee", "Mayor"), true);
});
