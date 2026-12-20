/**
 * Ministers' gifts, hospitality and external meetings, from GOV.UK transparency releases:
 *   - "Register of Ministers' Gifts and Hospitality: <Month> <Year>" (monthly, all departments)
 *   - each department's "ministerial ... meetings" releases (quarterly)
 * Read via the GOV.UK content/search APIs and the CSV files they attach (no key needed).
 *
 * Column names differ between departments, so columns are found by their wording.
 * Ministers are matched to an MP or peer by name only (INFERRED). The organisation or person
 * met, or who gave the gift, is stored as written. It is linked to an organisation already on the
 * site with exactly that name (INFERRED). For gifts and hospitality, where the cell names one giver
 * and no page has that name, a page is made for the giver from the record itself, labelled
 * GIVER_TYPE (the record does not say whether the giver is a person or an organisation). Meetings
 * never make pages: their cells often list several names.
 *
 * Env: MINISTERS_MONTHS (how many months back; default 24 on the first run, then 4)
 */
import { createHash } from "node:crypto";
import { parseCSV } from "@workspace/db/ingestion/ecParse";
import { pool } from "../pipeline.js";
import { parseLooseDate } from "../lib/new-sources-parse.js";
import { loadDeclarations, fetchText, sleep, type Declaration } from "../lib/declarations.js";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

const SOURCE_URL = "https://www.gov.uk/search/transparency-and-freedom-of-information-releases?keywords=ministers+gifts+hospitality+meetings";

type Attachment = { title?: string; url?: string; content_type?: string };
type Kind = "gift" | "hospitality" | "meeting";

const pick = (row: Record<string, string>, re: RegExp) => {
  const k = Object.keys(row).find((h) => re.test(h.trim().toLowerCase()));
  return k ? (row[k] ?? "").trim() : "";
};


/** org_type for pages made from a gift or hospitality giver cell. */
export const GIVER_TYPE = "Named in ministers' gifts or hospitality";
/** One giver, not a list or a placeholder. "&" and "and" are allowed (as in company names). */
export const singleGiver = (who: string) =>
  !!who && who.length >= 3 && who.length <= 120 && !/[,;/|\n]/.test(who) && !/^(various|private|personal|anonymous|n\/?a|nil|none|not known|unknown)\b/i.test(who.trim());

const isNil = (v: string) => !v || /^(nil( return)?|n\/a|none|-)$/i.test(v.trim());

export function rowsToItems(kind: Kind, csv: string, ctx: { dept: string; file: string }): Omit<Declaration, "externalId">[] {
  const rows = parseCSV(csv.replace(/^\uFEFF/, ""));
  const out: Omit<Declaration, "externalId">[] = [];
  let minister = "";
  for (const r of rows) {
    const m = pick(r, /^minister/);
    if (m) minister = m.replace(/\s+/g, " ");
    if (!minister) continue;
    const who =
      kind === "meeting"
        ? pick(r, /(individual|organisation|organization|attendee|met with|who)/)
        : kind === "gift"
          ? pick(r, /(given to or received from|received from|given to|who)/)
          : pick(r, /(offered|individual|organisation|provider|from)/);
    const what = kind === "meeting" ? pick(r, /purpose/) : kind === "gift" ? pick(r, /^gift/) : pick(r, /type of hospitality|hospitality/);
    if (isNil(who) && isNil(what)) continue;
    const dateRaw = pick(r, /^date/);
    const value = pick(r, /value/).replace(/[£,\s]/g, "");
    const direction = kind === "gift" ? pick(r, /given or received/) : "";
    const outcome = kind === "gift" ? pick(r, /outcome/) : "";
    const label = kind === "meeting" ? "Ministerial meeting" : kind === "gift" ? `Ministerial gift${direction ? ` (${direction.toLowerCase()})` : ""}` : "Ministerial hospitality";
    const text = [
      kind === "meeting" ? `Met: ${who}` : `${kind === "gift" ? "From/to" : "Offered by"}: ${who}`,
      what ? `${kind === "meeting" ? "Purpose" : kind === "gift" ? "Gift" : "Type"}: ${what}` : "",
      outcome ? `Outcome: ${outcome}` : "",
      `Department: ${ctx.dept}`,
    ]
      .filter(Boolean)
      .join("\n");
    out.push({
      person: { kind: "name", name: minister },
      category: label,
      recordType: kind === "meeting" ? "meeting" : "interest",
      text,
      title: `${label}: ${minister} – ${who}`.slice(0, 250),
      date: parseLooseDate(dateRaw),
      amount: /^\d+(\.\d+)?$/.test(value) ? value : null,
      existingOrgName:
        kind !== "meeting" && singleGiver(who) ? who : who && !/[,;&]|\band\b/i.test(who) ? who : null,
      newOrgIfNone: kind !== "meeting" && singleGiver(who) ? { orgType: GIVER_TYPE, nameScope: "ministers:giver" } : null,
      raw: { ...r, department: ctx.dept, file: ctx.file },
    });
  }
  return out;
}

async function content(path: string) {
  try {
    return JSON.parse(await fetchText(`https://www.gov.uk/api/content${path}`, "application/json"));
  } catch {
    return null;
  }
}

async function main() {
  // First run reads two years; after that, the last 4 months (departments publish late and revise).
  const prev = await pool.query(
    `select last_success_at from sources where url = $1 and last_success_at is not null limit 1`,
    [SOURCE_URL],
  );
  // Earlier imports read some Windows-1252 files as UTF-8 ("£" became "\uFFFD"); if any remain, read two years again to correct them.
  const garbled = await pool.query(
    `select 1 from records r join sources s on s.id = r.source_id left join interest_details i on i.record_id = r.id
     where s.url = $1 and (r.summary like '%' || chr(65533) || '%' or i.description like '%' || chr(65533) || '%') limit 1`,
    [SOURCE_URL],
  );
  // Records read before givers had pages (parse version mintrans_v1): read two years again once to link them.
  const older = await pool.query(
    `select 1 from records r join sources s on s.id = r.source_id where s.url = $1 and r.parse_version = 'mintrans_v1' limit 1`,
    [SOURCE_URL],
  );
  const months = Number(process.env.MINISTERS_MONTHS ?? (prev.rows.length && !garbled.rows.length && !older.rows.length ? 4 : 24));
  console.log(`Ministers' gifts, hospitality and meetings (last ${months} months)`);
  const files: { kind: Kind; dept: string; url: string }[] = [];

  // Monthly central register of gifts and hospitality.
  const now = new Date();
  for (let i = 0; i < months; i++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const pub = await content(`/government/publications/register-of-ministers-gifts-and-hospitality-${MONTHS[d.getUTCMonth()]}-${d.getUTCFullYear()}`);
    for (const a of (pub?.details?.attachments ?? []) as Attachment[]) {
      if (a.content_type !== "text/csv" || !a.url) continue;
      const kind: Kind | null = /hospitality/i.test(a.title ?? "") ? "hospitality" : /gift/i.test(a.title ?? "") ? "gift" : null;
      if (kind) files.push({ kind, dept: (a.title ?? "").split(/\s+-\s+/)[0], url: a.url });
    }
    await sleep(100);
  }

  // Departments' quarterly meetings releases.
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1));
  const search = JSON.parse(
    await fetchText(
      "https://www.gov.uk/api/search.json?q=ministerial+meetings&filter_content_store_document_type=transparency&count=1000&order=-public_timestamp&fields=title,link,public_timestamp",
      "application/json",
    ),
  );
  const pubs = (search.results as { title: string; link: string; public_timestamp: string }[]).filter(
    (r) => /minist/i.test(r.title) && /meeting/i.test(r.title) && new Date(r.public_timestamp) >= since,
  );
  for (const p of pubs) {
    const c = await content(p.link);
    for (const a of (c?.details?.attachments ?? []) as Attachment[]) {
      if (a.content_type === "text/csv" && a.url && /meeting/i.test(a.title ?? "")) files.push({ kind: "meeting", dept: p.title.split(/[:–-]/)[0].trim(), url: a.url });
    }
    await sleep(100);
  }
  console.log(`${files.length} CSV files`);

  const items: Declaration[] = [];
  const seen = new Map<string, number>();
  let unreadable = 0;
  for (const f of files) {
    try {
      const rows = rowsToItems(f.kind, await fetchText(f.url, "text/csv"), { dept: f.dept, file: f.url });
      for (const it of rows) {
        const base = createHash("sha1").update([it.category, it.text, it.date?.toISOString() ?? "", (it.person as { name: string }).name].join("|")).digest("hex").slice(0, 20);
        const n = (seen.get(base) ?? 0) + 1;
        seen.set(base, n);
        items.push({ ...it, externalId: n > 1 ? `${base}-${n}` : base });
      }
    } catch (err) {
      unreadable++;
      console.warn(`  Skipped ${f.url}: ${err instanceof Error ? err.message : err}`);
    }
    await sleep(80);
  }
  console.log(`${items.length} entries (${unreadable} files could not be read)`);
  await loadDeclarations(
    {
      sourceName: "Ministers' gifts, hospitality and meetings (GOV.UK transparency data)",
      sourceType: "other",
      sourceUrl: SOURCE_URL,
      externalIdType: "ministers_transparency",
      parseVersion: "mintrans_v2",
    },
    items,
  );
  // Some files give dates that have not happened yet (typing errors in the source). The date is
  // kept as written, with a note, never corrected by guesswork.
  const future = await pool.query(
    `update records r set disclosure_note = 'The date is as written in the source file, but it is later than today, so it is probably a typing error in that file.', updated_at = now()
     from sources s where s.id = r.source_id and s.url = $1 and r.date > now() and r.disclosure_note is distinct from 'The date is as written in the source file, but it is later than today, so it is probably a typing error in that file.'`,
    [SOURCE_URL],
  );
  if (future.rowCount) console.log(`${future.rowCount} entries have a date later than today in the source file (noted, not changed)`);
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
