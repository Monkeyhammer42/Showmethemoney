import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { chNameToDisplay, parseOfficers, parsePscIndividuals, personNameMatchKey } from "./companies-house-parse.js";

const dir = join(dirname(fileURLToPath(import.meta.url)), "../../fixtures/companies-house");
const officers = JSON.parse(readFileSync(join(dir, "officers-sample.json"), "utf8"));
const pscs = JSON.parse(readFileSync(join(dir, "pscs-sample.json"), "utf8"));

test("CH names: 'SURNAME, Forename' becomes 'Forename Surname'", () => {
  assert.equal(chNameToDisplay("SMITH, John Michael"), "John Michael Smith");
  assert.equal(chNameToDisplay("O'BRIEN-JONES, Mary"), "Mary O'Brien-Jones");
  assert.equal(chNameToDisplay("EXAMPLE NOMINEES LIMITED"), "Example Nominees Limited");
});

test("CH officers: keeps each role, drops blanks, reads ids and dates", () => {
  const parsed = parseOfficers(officers.items);
  assert.equal(parsed.length, 4);
  const dir = parsed.find((o) => o.officerRole === "director" && o.name.startsWith("SMITH"))!;
  assert.equal(dir.chOfficerId, "AbC123xyz|director|2018-04-01");
  assert.equal(dir.dobYear, 1970);
  const mary = parsed.find((o) => o.name.startsWith("O'BRIEN"))!;
  assert.equal(mary.resignedOn, "2020-06-30");
});

test("CH PSCs: only individuals are kept", () => {
  const parsed = parsePscIndividuals(pscs.items);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].displayName, "John Michael Smith");
  assert.equal(parsed[0].chPscId, "PscId1");
});

test("Name-only match key ignores titles and middle names (still only an inferred link)", () => {
  assert.equal(personNameMatchKey("Rt Hon John Smith MP"), "john smith");
  assert.equal(personNameMatchKey("John Michael Smith"), "john smith");
  assert.notEqual(personNameMatchKey("Jane Smith"), personNameMatchKey("John Smith"));
});
