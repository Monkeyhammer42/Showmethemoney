import { test } from "node:test";
import assert from "node:assert/strict";
import { checkStory, earliestPublishDay, workingDaysBetween, type Story, type CheckContext } from "../src/rules.ts";

const holidays = new Set(["2026-12-25", "2026-12-28", "2027-01-01"]);
const ctx = (over: Partial<CheckContext> = {}): CheckContext => ({ today: "2026-12-21", holidays, replyWait: 5, replies: [], ...over });
const story = (over: Partial<Story> = {}): Story => ({
  slug: "s",
  title: "A title",
  standfirst: "A standfirst",
  status: "draft",
  replyTo: [],
  replyRequested: null,
  publishedOn: null,
  editorNotes: [],
  claims: [{ id: "c1", text: "Something happened", source: { tracker: "records/1" } }],
  body: "Something happened [c1].",
  ...over,
});
const rules = (s: Story, c = ctx()) => checkStory(s, c).map((p) => p.rule);

test("a sourced draft passes", () => {
  assert.deepEqual(rules(story()), []);
});

test("a claim with no source fails", () => {
  assert.deepEqual(rules(story({ claims: [{ id: "c1", text: "Something happened", source: null }] })), ["claim-source"]);
});

test("text citing a claim that isn't listed fails, and an unused claim fails", () => {
  assert.deepEqual(rules(story({ body: "Something [c2]." })).sort(), ["claim-marker", "claim-unused"]);
});

test("needsCheck source is fine in a draft but blocks checked", () => {
  const claims = [{ id: "c1", text: "TPP said so", source: { url: "https://example.org/x", title: "A report", ruling: false, needsCheck: true } }];
  assert.deepEqual(rules(story({ claims })), []);
  assert.deepEqual(rules(story({ claims, status: "checked" })), ["claim-checked"]);
});

test("'corrupt' without an official ruling fails; with a ruling in the same sentence passes", () => {
  assert.deepEqual(rules(story({ body: "Something happened [c1]. This is corrupt." })), ["motive-or-crime"]);
  assert.deepEqual(rules(story({ title: "Bribery at the ministry" })), ["motive-or-crime"]);
  const ruling = [
    { id: "c1", text: "Something happened", source: { tracker: "records/1" } },
    { id: "c2", text: "The committee found a breach", source: { url: "https://publications.parliament.uk/x", title: "Committee report", ruling: true, needsCheck: false } },
  ];
  assert.deepEqual(rules(story({ claims: ruling, body: "Something happened [c1]. The Standards Committee found he broke the rules [c2]." })), []);
  // A ruling cited in a different sentence does not cover it.
  assert.deepEqual(rules(story({ claims: ruling, body: "Something happened [c1]. A ruling exists [c2]. He broke the rules." })), ["motive-or-crime"]);
});

test("motive wording like 'in return for' is flagged", () => {
  assert.deepEqual(rules(story({ body: "Contracts came in return for the money [c1]." })), ["motive-or-crime"]);
});

test("an unclosed opinion block fails", () => {
  assert.deepEqual(rules(story({ body: "Something happened [c1].\n\n:::opinion\nWe think this is wrong.\n" })), ["opinion-block"]);
  assert.deepEqual(rules(story({ body: "Something happened [c1].\n\n:::opinion\nWe think this is wrong.\n:::\n" })), []);
});

test("reply-requested needs a date and a recipient", () => {
  assert.deepEqual(rules(story({ status: "reply-requested" })).sort(), ["reply-date", "reply-to"]);
});

test("working days skip weekends and bank holidays", () => {
  // Mon 21 Dec 2026: Tue 22, Wed 23, Thu 24 (1-3), Fri 25 holiday, weekend, Mon 28 holiday, Tue 29 (4), Wed 30 (5)
  assert.equal(earliestPublishDay("2026-12-21", 5, holidays), "2026-12-30");
  assert.equal(workingDaysBetween("2026-12-21", "2026-12-28", holidays), 3);
  assert.equal(workingDaysBetween("2026-12-21", "2026-12-29", holidays), 4);
});

test("publishing is blocked until 5 working days have passed, unless a reply arrived", () => {
  const s = story({ status: "published", replyTo: ["TPP"], replyRequested: "2026-12-21", publishedOn: "2026-12-23" });
  assert.deepEqual(rules(s, ctx({ today: "2026-12-23" })), ["reply-wait", "reply-wait"]);
  assert.deepEqual(rules({ ...s, publishedOn: "2026-12-30" }, ctx({ today: "2026-12-30" })), []);
  const reply = { id: "r1", story: "s", from: "TPP", received: "2026-12-22", body: "Our reply" };
  assert.deepEqual(rules(s, ctx({ today: "2026-12-23", replies: [reply] })), []);
});

test("published needs a request date", () => {
  assert.ok(rules(story({ status: "published", publishedOn: "2026-12-21" })).includes("reply-date"));
});

import { storyProgress, checkClaims } from "../src/rules.ts";

test("next step walks a story through draft, checked, reply and publish", () => {
  const c = ctx({ today: "2026-12-21" });
  const unconfirmed = [{ id: "c1", text: "Something happened", source: { url: "https://example.org", title: "A report", ruling: false, needsCheck: true } }];
  assert.match(storyProgress(story({ claims: unconfirmed }), c, []).next, /Open the source for c1/);
  assert.match(storyProgress(story(), c, []).next, /status: checked/);
  assert.match(storyProgress(story({ status: "checked", replyTo: ["TPP"] }), c, []).next, /Send the right-of-reply letter/);
  assert.match(storyProgress(story({ status: "reply-requested", replyTo: ["TPP"], replyRequested: "2026-12-21" }), c, []).next, /earliest publishing day is 2026-12-30/);
  assert.match(storyProgress(story({ status: "reply-requested", replyTo: ["TPP"], replyRequested: "2026-12-21" }), ctx({ today: "2026-12-30" }), []).next, /Ready to publish/);
  assert.match(storyProgress(story(), c, [{ story: "s", rule: "x", detail: "y" }]).next, /Fix the problem/);
});

test("explainers get the same claim rules as stories", () => {
  const rulesOf = (body: string) => checkClaims("e", ["T"], body, [{ id: "c1", text: "A fact", source: { tracker: "coverage" } }], null).map((p) => p.rule);
  assert.deepEqual(rulesOf("A fact [c1]."), []);
  assert.deepEqual(rulesOf("A fact [c1]. They took a bribe."), ["motive-or-crime"]);
});
