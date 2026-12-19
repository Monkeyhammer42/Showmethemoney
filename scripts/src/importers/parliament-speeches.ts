/**
 * Hansard: times an MP's own spoken words in the Commons contain the name of an organisation
 * they have a declared record with (an interest, donation or travel record on this site).
 *
 * For each MP and organisation pair, searches Hansard's public API (no key) for that MP's
 * spoken contributions containing the organisation's name, and keeps a result only if the
 * name really appears in the text. The name appearing is a fact; whether the words refer to
 * the same organisation is not checked, and the site says so.
 *
 * Pairs searched in the last SPEECHES_REFRESH_DAYS (default 30) are skipped, so later runs
 * are short. SPEECHES_MAX_PAIRS limits one run (default: no limit).
 */
import { pool } from "../pipeline.js";
import { fetchText, sleep } from "../lib/declarations.js";

const REFRESH_DAYS = Number(process.env.SPEECHES_REFRESH_DAYS ?? 30);
const MAX_PAIRS = Number(process.env.SPEECHES_MAX_PAIRS ?? 0);
const DELAY = Number(process.env.HANSARD_DELAY_MS ?? 250);

// One-word names that are also everyday words, places or services everyone mentions.
const TOO_COMMON = new Set(
  "january february march april may june july august september october november december monday tuesday wednesday thursday friday saturday sunday pure republic newton bridge nhs ipsa unite reform future together action".split(" "),
);

/** The name to search for: the organisation's name without company suffixes. Null if too short or vague to search. */
export function searchName(name: string): string | null {
  const s = name
    .replace(/\s*\(.*?\)\s*/g, " ")
    .replace(/[,.]?\s+(ltd|limited|plc|llp|inc|llc|co|company|group|holdings|uk)\.?$/gi, "")
    .replace(/[,.]?\s+(ltd|limited|plc|llp)\.?$/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!/[a-z]/i.test(s)) return null;
  const oneWord = !s.includes(" ");
  if (oneWord) {
    if (TOO_COMMON.has(s.toLowerCase())) return null;
    // Short names only when written in capitals (BBC, GMB, NFU); others need at least 5 letters.
    if (s.length < 3 || (s.length < 5 && s !== s.toUpperCase())) return null;
  } else if (s.length < 6) return null;
  // Words that would match almost any debate.
  if (/^(the )?(government|house of commons|house of lords|parliament|labour|conservative|liberal democrats?|anonymous|private|various|unknown|n\/?a)$/i.test(s)) return null;
  return s;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Whole-word match. One-word names must match their capitals exactly ("Apple", not "apple"). */
export function containsName(text: string, name: string) {
  const flags = name.includes(" ") ? "iu" : "u";
  return new RegExp(`(^|[^\\p{L}\\p{N}])${esc(name)}($|[^\\p{L}\\p{N}])`, flags).test(text);
}
const plain = (html: string) => html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

type Hit = {
  ContributionExtId: string;
  ContributionTextFull?: string;
  ContributionText?: string;
  SittingDate?: string;
  House?: string;
  DebateSection?: string;
  DebateSectionExtId?: string;
};

async function main() {
  console.log("Hansard: MPs' spoken words that name organisations they have records with");
  const pairs = await pool.query<{ person_id: number; member_id: number; organisation_id: number; org_name: string }>(
    `select distinct r.person_id, p.parliament_member_id as member_id, r.organisation_id, o.name as org_name
     from records r
     join people p on p.id = r.person_id
     join organisations o on o.id = r.organisation_id
     left join speech_searches s on s.person_id = r.person_id and s.organisation_id = r.organisation_id
     where p.chamber = 'House of Commons' and p.parliament_member_id is not null
       and r.record_type in ('interest', 'donation', 'travel')
       and r.review_status in ('auto_ingested', 'human_checked', 'corrected')
       and coalesce(o.org_type, '') not in ('Political Party', 'Registered Political Party')
       and (s.searched_at is null or s.searched_at < now() - make_interval(days => $1))
     order by r.person_id, r.organisation_id`,
    [REFRESH_DAYS],
  );
  let todo = pairs.rows;
  if (MAX_PAIRS > 0) todo = todo.slice(0, MAX_PAIRS);
  console.log(`${pairs.rows.length} pairs to search${MAX_PAIRS ? `, doing ${todo.length} this run` : ""}`);

  let searched = 0;
  let found = 0;
  let failed = 0;
  for (const p of todo) {
    const name = searchName(p.org_name);
    let n = 0;
    if (name) {
      try {
        const url =
          `https://hansard-api.parliament.uk/search/contributions/Spoken.json?queryParameters.memberId=${p.member_id}` +
          `&queryParameters.searchTerm=${encodeURIComponent(`"${name}"`)}&queryParameters.house=Commons&queryParameters.take=100`;
        const j = JSON.parse(await fetchText(url, "application/json")) as { Results?: Hit[] };
        for (const h of j.Results ?? []) {
          const text = plain(h.ContributionTextFull ?? h.ContributionText ?? "");
          if (!h.ContributionExtId || !containsName(text, name)) continue;
          const i = Math.max(0, text.toLowerCase().indexOf(name.toLowerCase()));
          const excerpt = (i > 160 ? "…" : "") + text.slice(Math.max(0, i - 160), i + name.length + 200) + (i + name.length + 200 < text.length ? "…" : "");
          await pool.query(
            `insert into speech_mentions (person_id, organisation_id, contribution_ext_id, sitting_date, house, debate_title, debate_ext_id, excerpt, matched_name)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             on conflict (person_id, organisation_id, contribution_ext_id) do update set excerpt = excluded.excerpt, debate_title = excluded.debate_title, fetched_at = now()`,
            [p.person_id, p.organisation_id, h.ContributionExtId, h.SittingDate?.slice(0, 10) ?? null, h.House ?? "Commons", h.DebateSection ?? null, h.DebateSectionExtId ?? null, excerpt, name],
          );
          n++;
        }
      } catch (e) {
        failed++;
        console.warn(`Could not search ${p.org_name} for member ${p.member_id}: ${e instanceof Error ? e.message : e}`);
        continue; // not marked as searched, so the next run tries again
      }
      await sleep(DELAY);
    }
    await pool.query(
      `insert into speech_searches (person_id, organisation_id, searched_at, found) values ($1, $2, now(), $3)
       on conflict (person_id, organisation_id) do update set searched_at = now(), found = excluded.found`,
      [p.person_id, p.organisation_id, n],
    );
    searched++;
    found += n;
    if (searched % 200 === 0) console.log(`${searched}/${todo.length} searched, ${found} mentions so far`);
  }
  console.log(`Done: ${searched} pairs searched, ${found} mentions found, ${failed} searches failed (tried again next run)`);
  await pool.end();
}

if (process.argv[1]?.includes("parliament-speeches")) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
