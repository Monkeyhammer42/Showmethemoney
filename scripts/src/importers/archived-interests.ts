/**
 * Older House of Commons register entries (2000 onwards) from mySociety's all-time Register of
 * Members' Financial Interests (CC BY 4.0, built from Parliament's published registers):
 * https://github.com/mysociety/parl_register_interests
 *
 * - Entries still on the current register are skipped (they come from Parliament's interests API).
 * - The MP is matched by Parliament's member number, using mySociety's people list (parlparse).
 *   An MP not yet on the site is added by that number. For MPs the list gives no number for (mostly those who
 *   left before 2010), Parliament's Members API is searched by exact name: used only when exactly one Commons
 *   member has that name and was sitting when the entry was first registered (shown as matched by name).
 * - An organisation is linked only when a name read from the entry's text (mySociety's extraction, or a
 *   "Name of donor:" style field) exactly matches an organisation page already here, ignoring case,
 *   punctuation and Ltd/Plc. Such links are always shown as "matched by name only".
 * - An amount is kept only when the entry gives exactly one £ figure.
 * The whole table is replaced (in one transaction) when mySociety's file has changed.
 */
import { asyncBufferFromUrl, parquetReadObjects } from "hyparquet";
import { pool, findOrCreatePerson } from "../pipeline.js";
import { fetchText, sleep } from "../lib/declarations.js";

const PARQUET =
  "https://raw.githubusercontent.com/mysociety/parl_register_interests/main/data/data_packages/all_time_register/register_of_interests.parquet";
const PEOPLE = "https://raw.githubusercontent.com/mysociety/parlparse/master/members/people.json";

type Row = {
  public_whip_id: string;
  member_name: string;
  category_name: string;
  free_text: string;
  earliest_declaration: string;
  latest_declaration: string;
  declared_in_latest: boolean;
  extracted_orgs: string | null;
};

export function plain(name: string) {
  return name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^the /, "")
    .replace(/\s+(limited|ltd|plc|llp)$/, "")
    .trim();
}

export function kindOf(category: string) {
  const c = category.toLowerCase();
  if (/employment|remunerat|clients|earnings/.test(c)) return "work";
  if (/gift|hospitality|visit/.test(c)) return "gift";
  if (/donation|sponsor|support/.test(c)) return "money";
  return "declared";
}

/** One clear £ amount, or none. */
export function singleAmount(text: string): number | null {
  const all = [...text.matchAll(/£\s?([0-9][0-9,]*(?:\.[0-9]{1,2})?)/g)].map((m) => Number(m[1].replace(/,/g, "")));
  const distinct = [...new Set(all.filter((v) => Number.isFinite(v) && v > 0))];
  return distinct.length === 1 ? distinct[0] : null;
}

export function namesInText(text: string, extracted: string | null) {
  const out: string[] = [];
  const m = text.match(/Name of (?:donor|payer|employer|company)\s*:\s*(.+?)(?:\s{2,}|\s+Address|\s+Amount|\.\s|;|$)/i);
  if (m) out.push(m[1]);
  for (const x of (extracted ?? "").split(";")) if (x.trim()) out.push(x.replace(/\s+Address$/i, ""));
  return [...new Set(out.map((x) => x.trim()).filter((x) => x.length >= 3))];
}

async function main() {
  console.log("Older register entries (mySociety all-time Register of Members' Financial Interests)");
  const people = JSON.parse(await fetchText(PEOPLE, "application/json")) as { persons: { id: string; identifiers?: { scheme: string; identifier: string | number }[] }[] };
  const whipToMember = new Map<string, number>();
  for (const p of people.persons) {
    const d = p.identifiers?.find((i) => i.scheme === "datadotparl_id");
    if (d && /^\d+$/.test(String(d.identifier))) whipToMember.set(p.id, Number(d.identifier));
  }
  console.log(`${whipToMember.size} people with a Parliament member number`);

  const file = await asyncBufferFromUrl({ url: PARQUET });
  const rows = (await parquetReadObjects({ file })) as Row[];
  const old = rows.filter((r) => !r.declared_in_latest && r.free_text?.trim());
  console.log(`${rows.length} entries read; ${old.length} are no longer on the current register`);
  // Nothing to do when mySociety's file has not changed since the last run.
  const latest = old.reduce((m, r) => (r.latest_declaration > m ? r.latest_declaration : m), "");
  const have = (await pool.query(`select count(*)::int as n, max(last_seen)::text as l from archived_interests`)).rows[0] as any;
  if (Number(have.n) === old.length && String(have.l ?? "") === latest && process.env.ARCHIVED_FORCE !== "true") {
    console.log("No change since the last run; nothing replaced.");
    await pool.end();
    return;
  }

  const personBy = new Map(
    ((await pool.query(`select id, parliament_member_id from people where parliament_member_id is not null`)).rows as any[]).map((r) => [Number(r.parliament_member_id), Number(r.id)]),
  );
  // Bodies usually named in passing ("registered with the Electoral Commission"), not as the giver or payer.
  const IN_PASSING = new Set(
    ["electoral commission", "house of commons", "house of lords", "parliament", "uk parliament", "advisory committee on business appointments", "northern ireland assembly", "scottish parliament", "national assembly for wales", "welsh assembly", "senedd", "hm revenue and customs", "hmrc", "parliamentary standards"].map((x) => x),
  );
  const orgBy = new Map<string, number>();
  for (const r of (
    await pool.query(`select id, name from organisations where coalesce(org_type, '') not in ('Individual donor') order by id`)
  ).rows as any[]) {
    const k = plain(String(r.name));
    if (k.length >= 4 && !IN_PASSING.has(k) && !orgBy.has(k)) orgBy.set(k, Number(r.id));
  }

  // MPs without a number in mySociety's list: one exact-name Commons member, sitting at the time.
  const byName = new Map<string, number | null>();
  const unmapped = new Map<string, { name: string; first: string }>();
  for (const r of old)
    if (!whipToMember.has(r.public_whip_id)) {
      const u = unmapped.get(r.public_whip_id);
      if (!u || r.earliest_declaration < u.first) unmapped.set(r.public_whip_id, { name: r.member_name, first: r.earliest_declaration });
    }
  for (const [whip, u] of unmapped) {
    const j = JSON.parse(
      await fetchText(`https://members-api.parliament.uk/api/Members/Search?Name=${encodeURIComponent(u.name)}&House=1&IsCurrentMember=false&take=20`, "application/json"),
    ) as { items?: { value: { id: number; nameDisplayAs: string; latestHouseMembership?: { membershipStartDate?: string; membershipEndDate?: string | null } } }[] };
    const exact = (j.items ?? []).map((i) => i.value).filter((v) => plain(v.nameDisplayAs) === plain(u.name));
    const yr = Number(u.first.slice(0, 4));
    const ok =
      exact.length === 1 &&
      Number((exact[0].latestHouseMembership?.membershipEndDate ?? "9999").slice(0, 4)) >= yr - 1;
    byName.set(whip, ok ? exact[0].id : null);
    await sleep(100);
  }
  console.log(`${unmapped.size} MPs had no member number in mySociety's list; ${[...byName.values()].filter(Boolean).length} found by exact name and dates`);

  let added = 0;
  const vals: { person: number | null; member: number | null; how: string | null; r: Row; org: number | null; orgName: string | null }[] = [];
  for (const r of old) {
    const numbered = whipToMember.get(r.public_whip_id) ?? null;
    const member = numbered ?? byName.get(r.public_whip_id) ?? null;
    const how = numbered ? "member number" : member ? "name and dates" : null;
    let person = member ? (personBy.get(member) ?? null) : null;
    if (member && !person) {
      const made = await findOrCreatePerson({ name: r.member_name, chamber: "Commons", ids: [{ type: "parliament_member_id", value: String(member) }], nameScope: "parliament:member" });
      person = Number(made.id);
      personBy.set(member, person);
      added++;
    }
    let org: number | null = null;
    let orgName: string | null = null;
    for (const n of namesInText(r.free_text, r.extracted_orgs)) {
      const id = orgBy.get(plain(n));
      if (id) {
        org = id;
        orgName = n;
        break;
      }
    }
    vals.push({ person, member, how, r, org, orgName });
  }
  console.log(`${added} former MPs added by member number; ${vals.filter((v) => v.org).length} entries matched to an organisation page by name`);

  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("truncate archived_interests");
    for (let i = 0; i < vals.length; i += 2000) {
      const b = vals.slice(i, i + 2000);
      await client.query(
        `insert into archived_interests (person_id, member_id, member_matched_by, member_name, category, kind, text, first_seen, last_seen, amount, organisation_id, org_name_in_text)
         select * from unnest($1::int[], $2::int[], $12::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::date[], $8::date[], $9::numeric[], $10::int[], $11::text[])`,
        [
          b.map((v) => v.person),
          b.map((v) => v.member),
          b.map((v) => v.r.member_name),
          b.map((v) => v.r.category_name.trim()),
          b.map((v) => kindOf(v.r.category_name)),
          b.map((v) => v.r.free_text.trim()),
          b.map((v) => v.r.earliest_declaration || null),
          b.map((v) => v.r.latest_declaration || null),
          b.map((v) => singleAmount(v.r.free_text)),
          b.map((v) => v.org),
          b.map((v) => v.orgName),
          b.map((v) => v.how),
        ],
      );
    }
    await client.query("commit");
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
  const size = (await pool.query(`select pg_size_pretty(pg_total_relation_size('archived_interests')) as s`)).rows[0] as any;
  console.log(`Done: ${vals.length} older entries saved (${size.s})`);
  await pool.end();
}

if (process.argv[1]?.endsWith("archived-interests.ts"))
  main().catch((e) => {
    console.error("Older register entries import failed:", e);
    process.exit(1);
  });
