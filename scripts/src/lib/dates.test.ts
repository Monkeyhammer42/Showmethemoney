import { test } from "node:test";
import assert from "node:assert/strict";
import { calendarDate, dayString } from "@workspace/db/calendarDate";
import { expectedDonationDays, expectedRecordDay, londonDay, sourceKind } from "./source-dates.js";
import { parseLooseDate } from "./new-sources-parse.js";

const day = (v: string) => dayString(calendarDate(v) ?? null);
const ZONES = ["UTC", "Europe/London", "America/Los_Angeles", "Pacific/Auckland", "Asia/Kolkata"];

function inEachZone(fn: () => void) {
  const before = process.env.TZ;
  try {
    for (const tz of ZONES) {
      process.env.TZ = tz;
      fn();
    }
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

test("calendar days are read as written, in every time zone", () => {
  inEachZone(() => {
    assert.equal(day("02/09/2026"), "2026-09-02"); // Electoral Commission DD/MM/YYYY
    assert.equal(day("30/09/2026"), "2026-09-30");
    assert.equal(day("2026-09-01"), "2026-09-01");
    assert.equal(day("2022-06-09T00:00:00+01:00"), "2022-06-09"); // NI Assembly: was stored as 8 June
    assert.equal(day("2021-08-03T00:00:00+01:00"), "2021-08-03"); // Contracts Finder award date
    assert.equal(day("2012-06-26T10:17:39"), "2012-06-26"); // Lords register
    assert.equal(day("1 September 2026"), "2026-09-01");
    assert.equal(day("17th July 2026"), "2026-07-17");
    assert.equal(calendarDate("31/02/2026"), undefined); // not a real day
    assert.equal(calendarDate(""), undefined);
    // Stored as midnight UTC, so the stored text is the day itself.
    assert.equal(calendarDate("02/09/2026")!.toISOString(), "2026-09-02T00:00:00.000Z");
    assert.equal(dayString(parseLooseDate("25/06/2025")), "2025-06-25");
    assert.equal(dayString(parseLooseDate("1 July 2026")), "2026-07-01");
    assert.equal(parseLooseDate("1900-01-00"), null); // not a real day in the source: no date, not 31 Dec 1899
    assert.equal(parseLooseDate("31/02/2025"), null);
  });
});

test("C0843912: received and accepted days as the Electoral Commission gives them", () => {
  // From the Electoral Commission's own CSV row for C0843912.
  const raw = { ECRef: "C0843912", ReceivedDate: "02/09/2026", AcceptedDate: "30/09/2026", ReportedDate: "30/10/2026" };
  inEachZone(() => {
    assert.deepEqual(expectedDonationDays(raw), { received: "2026-09-02", accepted: "2026-09-30" });
    assert.equal(expectedRecordDay("ec", raw, null), "2026-09-30"); // the record's date is the accepted day
  });
});

test("each source's day is re-derived from its own raw row", () => {
  assert.equal(sourceKind("Northern Ireland Assembly Register of Members' Interests"), "ni");
  assert.equal(sourceKind("Contracts Finder (public contract awards)"), "contracts");
  assert.equal(sourceKind("Electoral Commission - Donations Register"), "ec");
  assert.equal(expectedRecordDay("ni", { RegisterEntryStartDate: "2022-06-09T00:00:00+01:00" }, "2022-06-08T23:00:00"), "2022-06-09");
  assert.equal(expectedRecordDay("contracts", { awardDate: "2021-08-03T00:00:00+01:00", published: "2022-02-09T11:20:21Z" }, null), "2021-08-03");
  assert.equal(expectedRecordDay("contracts", { published: "2022-02-09T11:20:21Z" }, null), "2022-02-09");
  assert.equal(expectedRecordDay("rmfi", { registrationDate: "2024-07-29" }, null), "2024-07-29");
  assert.equal(expectedRecordDay("rmfi", {}, null), null); // source gives no date
  assert.equal(expectedRecordDay("ministers", { Date: "25/06/2025" }, null), "2025-06-25");
  assert.equal(expectedRecordDay("scottish", { date: "2026-07-17T12:00:00.000Z" }, null), "2026-07-17");
  assert.equal(expectedRecordDay("other", { date: "2026-01-01" }, null), undefined); // unknown source: left alone
});

test("ACOBA: a publishing time is turned into the London day once, then left alone", () => {
  assert.equal(londonDay("2022-06-20T23:00:00"), "2022-06-21"); // 23:00 UTC in summer is 00:00 London next day
  assert.equal(londonDay("2025-01-10T23:30:00"), "2025-01-10"); // winter: London is UTC
  assert.equal(expectedRecordDay("acoba", {}, "2025-03-31T23:00:00"), "2025-04-01");
  assert.equal(expectedRecordDay("acoba", {}, "2025-04-01T00:00:00"), undefined); // already a day: never shifted again
});
