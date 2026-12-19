import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseAdviceTitle,
  parseLetterTitle,
  parseMinistersList,
  parseMspRegister,
  mspPageSlug,
  parseLooseDate,
  personMatchKey,
} from "./new-sources-parse.js";

test("advice titles: only former ministers, name put in reading order", () => {
  assert.deepEqual(parseAdviceTitle("Hammond, Stephen - Minister of State, Department of Health and Social Care - ACOBA advice"), {
    name: "Stephen Hammond",
    formerRole: "Minister of State, Department of Health and Social Care",
  });
  assert.equal(parseAdviceTitle("David Lammy - former Deputy Prime Minister, Lord Chancellor - advice under the Business Appointment Rules")?.name, "David Lammy");
  // Officials and special advisers are not read (their names could match an MP by accident).
  assert.equal(parseAdviceTitle("Smith, Adam - Chief of Staff to the Chancellor of the Exchequer, HM Treasury - ACOBA advice"), null);
  assert.equal(parseAdviceTitle("Harrison, Sarah - Chief Operating Officer, the Cabinet Office - ACOBA advice"), null);
});

test("advice letters: role and employer", () => {
  assert.deepEqual(parseLetterTitle("Advice letter: Poppy Gustafsson, Non-Executive Board Member, CFC Group Limited"), {
    role: "Non-Executive Board Member",
    employer: "CFC Group Limited",
  });
  assert.deepEqual(parseLetterTitle("Advice letter: Jo Bloggs, Self-employed consultant"), { role: "Self-employed consultant", employer: null });
  assert.equal(parseLetterTitle("Advice letter: Jo Bloggs, Adviser, self-employed")?.employer, null);
  // Newer letters (from 2026) are titled "Advice:" rather than "Advice letter:".
  assert.deepEqual(parseLetterTitle("Advice: Rishi Sunak, Member of the Bloomberg New Economy Forum Advisory Board, Bloomberg"), {
    role: "Member of the Bloomberg New Economy Forum Advisory Board",
    employer: "Bloomberg",
  });
  assert.equal(parseLetterTitle("Something else"), null);
});

test("ministers' list: minister, category and entries; introduction skipped", () => {
  const html = `<h2>INTRODUCTION</h2><ul><li>not an entry</li></ul>
<h2>CABINET OFFICE</h2>
<h3>The Rt Hon Hamish Falconer MP, Minister of State (attends Cabinet)</h3>
<h4>2. Directorships</h4><ul><li>Director, Upon a Hill Limited</li></ul>
<h4>5. Any other relevant interests</h4><h5>Trade union memberships</h5><ul><li>Member, GMB</li></ul>`;
  const out = parseMinistersList(html);
  assert.equal(out.length, 2);
  assert.equal(out[0].minister, "The Rt Hon Hamish Falconer MP");
  assert.equal(out[0].category, "Directorships");
  assert.equal(out[1].category, "Any other relevant interests: Trade union memberships");
  assert.equal(out[1].department, "CABINET OFFICE");
});

test("MSP page: reads the register tab, not the contact tab", () => {
  const html = `<div class="msp-list"><div class="msp-list__block"><h4 class="msp-list__title h5">Contact online</h4><p class="msp-list__subtitle">Email</p></div></div>
<h4 class="h5">Jo Bloggs&#39;s register of interests</h4>
<div class="msp-list">
<div class="msp-list__block"><h4 class="msp-list__title h5"><span>Gifts</span></h4><p class="msp-list__subtitle">No registrable interests.</p></div>
<div class="msp-list__block"><h4 class="msp-list__title h5"><span>Voluntary</span></h4><p class="msp-list__subtitle">Chair of a group. [Registered 17 July 2026]</p></div>
</div><p class="key-link-block">`;
  const out = parseMspRegister(html);
  assert.equal(out.length, 1);
  assert.equal(out[0].category, "Voluntary");
  assert.equal(out[0].date?.toISOString().slice(0, 10), "2026-07-17");
  assert.equal(mspPageSlug({ PersonID: 1, ParliamentaryName: "Constance, Angela", IsCurrent: true }), "angela-constance");
});

test("loose dates and name keys", () => {
  assert.equal(parseLooseDate("46217")?.toISOString().slice(0, 10), "2026-07-14");
  assert.equal(parseLooseDate("03/02/2026")?.toISOString().slice(0, 10), "2026-02-03");
  assert.equal(parseLooseDate("Nil Return"), null);
  assert.equal(personMatchKey("The Rt Hon Sir Keir Starmer KCB KC MP"), "keir starmer");
  assert.equal(personMatchKey("Baroness Anderson of Stoke-on-Trent"), "anderson of stoke-on-trent");
});
