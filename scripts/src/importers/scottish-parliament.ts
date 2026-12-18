/**
 * Scottish Parliament Register of Interests, for every current MSP.
 * Sources (no key needed):
 *   https://data.parliament.scot/api/members        (who is a current MSP; PersonID)
 *   https://www.parliament.scot/msps/current-and-previous-msps/<name>  (each MSP's register,
 *     read from the page because the register is not in the open data feed)
 * People are matched by the Parliament's PersonID (verified). Entry text is stored as written.
 */
import { createHash } from "node:crypto";
import { pool } from "../pipeline.js";
import { mspDisplayName, mspPageSlug, parseMspRegister, type Msp } from "../lib/new-sources-parse.js";
import { loadDeclarations, fetchText, sleep, type Declaration } from "../lib/declarations.js";

const API = "https://data.parliament.scot/api/members";
const PAGE = "https://www.parliament.scot/msps/current-and-previous-msps/";

async function main() {
  console.log("Scottish Parliament interests");
  const all = JSON.parse(await fetchText(API, "application/json")) as Msp[];
  const current = all.filter((m) => m.IsCurrent);
  console.log(`${current.length} current MSPs`);
  const items: Declaration[] = [];
  const missed: string[] = [];
  const seen = new Map<string, number>();
  for (const m of current) {
    const name = mspDisplayName(m);
    let html = "";
    try {
      html = await fetchText(PAGE + mspPageSlug(m), "text/html");
    } catch {
      missed.push(name);
      continue;
    }
    for (const e of parseMspRegister(html)) {
      const base = createHash("sha1").update([m.PersonID, e.category, e.text].join("|")).digest("hex").slice(0, 20);
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      items.push({
        externalId: n > 1 ? `${base}-${n}` : base,
        person: {
          kind: "ids",
          name,
          chamber: "Scottish Parliament",
          ids: [{ type: "scottish_parliament_person_id", value: String(m.PersonID) }],
          nameScope: "scotparl:member",
        },
        category: `Scottish Parliament interest: ${e.category}`,
        text: e.text,
        title: `Scottish Parliament interest (${e.category}): ${name}`,
        date: e.date,
        raw: { personId: m.PersonID, page: PAGE + mspPageSlug(m), ...e },
      });
    }
    await sleep(Number(process.env.SCOT_DELAY_MS ?? 300));
  }
  if (missed.length) console.warn(`Could not find the page for ${missed.length} MSPs: ${missed.join(", ")}`);
  console.log(`${items.length} declarations`);
  await loadDeclarations(
    {
      sourceName: "Scottish Parliament Register of Interests",
      sourceType: "register_of_interests",
      sourceUrl: "https://www.parliament.scot/msps/register-of-interests",
      externalIdType: "scottish_parliament_interest",
      parseVersion: "scot_v1",
      retireUnseen: missed.length < 10,
    },
    items,
  );
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
