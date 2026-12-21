import { calendarDate } from "@workspace/db/calendarDate";
/**
 * House of Lords Register of Interests, for every current member of the Lords.
 * Source: UK Parliament Members API (no key needed):
 *   GET /api/Members/Search?House=2&IsCurrentMember=true
 *   GET /api/Members/{id}/RegisteredInterests
 * People are matched by Parliament member id only (verified). The register's text is stored
 * as written; organisations are not guessed from it.
 *
 * Env: LORDS_LIMIT (max members, for testing), LORDS_DELAY_MS (pause between calls, default 150)
 */
import { pool } from "../pipeline.js";
import { loadDeclarations, fetchText, sleep, type Declaration } from "../lib/declarations.js";

const BASE = process.env.PARLIAMENT_API_BASE ?? "https://members-api.parliament.uk/api";

type Member = { id: number; nameDisplayAs: string; latestParty?: { name?: string } };
type Interest = { id: number; interest: string; createdWhen?: string; deletedWhen?: string | null; childInterests?: Interest[] };
type Category = { id: number; name: string; interests: Interest[] };

async function currentLords(): Promise<Member[]> {
  const out: Member[] = [];
  for (let skip = 0; skip < 5000; skip += 20) {
    const j = JSON.parse(await fetchText(`${BASE}/Members/Search?House=2&IsCurrentMember=true&skip=${skip}&take=20`, "application/json"));
    const items = (j.items ?? []).map((x: { value: Member }) => x.value);
    out.push(...items);
    if (items.length < 20) break;
  }
  return out;
}

export function lordsDeclarations(m: Member, cats: Category[]): Declaration[] {
  const out: Declaration[] = [];
  for (const c of cats) {
    for (const it of c.interests ?? []) {
      if (it.deletedWhen) continue;
      const children = (it.childInterests ?? []).filter((x) => !x.deletedWhen).map((x) => x.interest.trim());
      const text = [it.interest.trim(), ...children].join("\n");
      const category = c.name.replace(/^Category \d+:\s*/i, "").trim() || c.name;
      out.push({
        externalId: String(it.id),
        person: {
          kind: "ids",
          name: m.nameDisplayAs,
          chamber: "House of Lords",
          party: m.latestParty?.name,
          ids: [{ type: "parliament_member_id", value: String(m.id) }],
          nameScope: "parliament:member",
        },
        category: `Lords interest: ${category}`,
        text,
        title: `Lords interest (${category}): ${m.nameDisplayAs}`,
        date: calendarDate(it.createdWhen) ?? null,
        raw: { memberId: m.id, category: c.name, ...it },
      });
    }
  }
  return out;
}

async function main() {
  const limit = process.env.LORDS_LIMIT ? Number(process.env.LORDS_LIMIT) : undefined;
  const delay = Number(process.env.LORDS_DELAY_MS ?? 150);
  console.log("House of Lords interests");
  let members = await currentLords();
  console.log(`${members.length} current members of the Lords`);
  if (limit) members = members.slice(0, limit);
  const items: Declaration[] = [];
  for (const [i, m] of members.entries()) {
    const j = JSON.parse(await fetchText(`${BASE}/Members/${m.id}/RegisteredInterests`, "application/json"));
    items.push(...lordsDeclarations(m, j.value ?? []));
    if ((i + 1) % 100 === 0) console.log(`  Read ${i + 1}/${members.length} members`);
    await sleep(delay);
  }
  console.log(`${items.length} declarations`);
  await loadDeclarations(
    {
      sourceName: "House of Lords Register of Interests",
      sourceType: "register_of_interests",
      sourceUrl: `${BASE}/Members/{id}/RegisteredInterests`,
      externalIdType: "lords_interest_id",
      parseVersion: "lords_v1",
      retireUnseen: !limit,
    },
    items,
  );
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
