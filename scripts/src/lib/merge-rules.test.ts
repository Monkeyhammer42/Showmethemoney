import { test } from "node:test";
import assert from "node:assert/strict";
import { BODY_WORD, bracketAcronym, donorNameKey, isDonorNameType, isIndividualType, stripDeregistered } from "@workspace/db/ingestion/nameKeys";
import { plainestSlug } from "@workspace/db/ingestion/tidySlugs";

test("individual donors: exact cleaned name (titles, capitals, punctuation, spacing ignored)", () => {
  assert.equal(donorNameKey("Mr Gary  Lubner"), "gary lubner");
  assert.equal(donorNameKey("Gary Lubner"), "gary lubner");
  assert.equal(donorNameKey("MR GARY LUBNER"), "gary lubner");
  assert.equal(donorNameKey("Sir Trevor Chinn CVO"), "trevor chinn");
  assert.equal(donorNameKey("Mr Gary Lubner XYZ"), "gary lubner xyz"); // unknown letters after a name are kept
  assert.equal(donorNameKey("Lord Michael Hintze"), "michael hintze");
  assert.equal(donorNameKey("Rt Hon Dame Jane Doe DBE"), "jane doe");
  assert.equal(donorNameKey("Daniel Luhde-Thompson"), "daniel luhde thompson");
  assert.equal(donorNameKey("Mr Ronald Lubner"), "ronald lubner");
});

test("near matches are NOT exact: nicknames, spelling, initials stay different", () => {
  assert.notEqual(donorNameKey("Mr Danny Luhde-Thompson"), donorNameKey("Daniel Luhde-Thompson"));
  assert.notEqual(donorNameKey("Chris Wood"), donorNameKey("Mr Christopher Wood"));
  assert.notEqual(donorNameKey("Simon Wiliam Smith"), donorNameKey("Simon William Smith"));
  assert.notEqual(donorNameKey("Andrew E Law"), donorNameKey("Andrew Law"));
  assert.notEqual(donorNameKey("Gary Lubner"), donorNameKey("Ronald Lubner"));
});

test("donor types: only the same type is combined; bodies are left to the body rules", () => {
  assert.ok(isIndividualType("Individual donor"));
  assert.ok(isIndividualType("Individual"));
  assert.ok(!isIndividualType("Impermissible Donor"));
  assert.ok(!isIndividualType("Company"));
  assert.ok(!isIndividualType(null));
  assert.ok(isDonorNameType("Impermissible Donor"));
  assert.ok(!isDonorNameType("Named in ministers' gifts or hospitality")); // no donor type: review only
  assert.ok(BODY_WORD.test("Inshmore Properties Ltd"));
  assert.ok(!BODY_WORD.test("Dmitry Leus"));
});

test("short name in brackets: only when the letters are the initials", () => {
  assert.equal(bracketAcronym("Her Majesty's Revenue and Customs (HMRC)"), "HMRC");
  assert.equal(bracketAcronym("Communication Workers Union (CWU)"), "CWU");
  assert.equal(bracketAcronym("Union of Shop, Distributive and Allied Workers (USDAW)"), "USDAW");
  assert.equal(bracketAcronym("Authors' Licensing and Collecting Society (ALCS)"), "ALCS");
  assert.equal(bracketAcronym("Scottish National Party (SNP)"), "SNP");
  assert.equal(bracketAcronym("Some Fund (XYZ)"), null); // letters are not the initials
  assert.equal(bracketAcronym("HMRC - JRS Grant"), null); // a grant scheme, not HMRC itself: kept separate
  assert.equal(bracketAcronym("Countess of Chester Hospital"), null);
});

test("de-registered marker", () => {
  assert.equal(stripDeregistered("British National Party [De-registered 08/01/16]"), "British National Party");
  assert.equal(stripDeregistered("British National Party"), "British National Party");
});

test("kept page takes the plainest address", () => {
  const pick = (xs: [number, string][]) => plainestSlug(xs.map(([id, slug]) => ({ id, slug }))).slug;
  assert.equal(pick([[3440, "co-operative-party-5"], [72, "co-operative-party"], [2689, "co-operative-party-2"]]), "co-operative-party");
  assert.equal(pick([[1, "the-electoral-commission"], [2, "electoral-commission"]]), "electoral-commission");
  assert.equal(pick([[9, "gary-lubner-3"], [5, "gary-lubner-2"]]), "gary-lubner-2");
});
