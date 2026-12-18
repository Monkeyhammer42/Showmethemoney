import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { parseBiography, toIsoDate } from "./parliament-biography-parse.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(readFileSync(join(__dirname, "../../fixtures/parliament/biography-sample.json"), "utf8"));

test("Parliament biography: parses posts, committees, party and house memberships", () => {
  const roles = parseBiography(4108, fixture);
  const kinds = roles.map((r) => r.roleKind).sort();
  assert.deepEqual(kinds, [
    "committee_membership",
    "government_post",
    "house_membership",
    "other_post",
    "party_affiliation",
  ]);
  const gov = roles.find((r) => r.roleKind === "government_post")!;
  assert.equal(gov.startDate, "2022-09-20");
  assert.equal(gov.endDate, "2023-11-13");
  assert.equal(gov.externalId, "members_api:4108:government_post:812:2022-09-20");
  assert.equal(gov.sourceUrl, "https://members.parliament.uk/member/4108/career");
});

test("Parliament biography: duplicate rows and blank names are dropped; committee links to committee page", () => {
  const roles = parseBiography(4108, fixture).filter((r) => r.roleKind === "committee_membership");
  assert.equal(roles.length, 1);
  assert.equal(roles[0].endDate, null);
  assert.equal(roles[0].detail, "Member");
  assert.equal(roles[0].house, "Commons", "numeric house 1 from the live API becomes Commons");
  assert.equal(roles[0].sourceUrl, "https://committees.parliament.uk/committee/158");
});

test("Parliament biography: non-parliament links are never used as source links", () => {
  const pps = parseBiography(4108, fixture).find((r) => r.roleKind === "other_post")!;
  assert.equal(pps.sourceUrl, "https://members.parliament.uk/member/4108/career");
});

test("toIsoDate handles nulls and junk", () => {
  assert.equal(toIsoDate(null), null);
  assert.equal(toIsoDate("not a date"), null);
  assert.equal(toIsoDate("2020-01-02T00:00:00"), "2020-01-02");
});
