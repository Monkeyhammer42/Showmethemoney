import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanAppgName, interestCounterparty } from "./rmfi-api-parse.js";

const f = (name: string, value: unknown) => ({ name, value });

test("cleanAppgName strips only the APPG wording", () => {
  assert.equal(cleanAppgName("All-Party Parliamentary Group for Italy"), "Italy");
  assert.equal(cleanAppgName("APPG Italy"), "Italy");
  assert.equal(cleanAppgName("British-Taiwanese APPG"), "British-Taiwanese");
  assert.equal(cleanAppgName("The British-Taiwanese All-Party Parliamentary Group"), "British-Taiwanese");
  assert.equal(cleanAppgName("APPG on Malaria and Neglected Tropical Diseases"), "Malaria and Neglected Tropical Diseases");
  assert.equal(cleanAppgName(null), null);
  assert.equal(cleanAppgName("N/A"), null);
});

test("company donor is linked with its Companies House number and value", () => {
  const c = interestCounterparty({
    category: { name: "Donations and other support (including loans) for activities as an MP" },
    fields: [
      f("Value", "12000.00"),
      f("DonorStatus", "Company"),
      f("DonorName", "Example Ltd"),
      f("DonorCompanyName", "Example Limited"),
      f("DonorCompanyIdentifier", "01234567"),
      f("DonorCompanyIdentifierSource", "Companies House"),
    ],
  });
  assert.equal(c.orgName, "Example Limited");
  assert.equal(c.companyNumber, "01234567");
  assert.equal(c.amount, "12000.00");
});

test("private individuals are not turned into organisations", () => {
  const c = interestCounterparty({
    category: { name: "Gifts, benefits and hospitality from UK sources" },
    fields: [f("Value", "500.00"), f("DonorStatus", "Individual"), f("DonorName", "A Person"), f("Appg", "APPG for Cricket")],
  });
  assert.equal(c.orgName, null);
  assert.equal(c.amount, "500.00");
  assert.equal(c.appgName, "Cricket");

  const job = interestCounterparty({
    category: { name: "Employment and earnings" },
    fields: [f("PayerName", "Someone"), f("PayerIsPrivateIndividual", true)],
  });
  assert.equal(job.orgName, null);
});
