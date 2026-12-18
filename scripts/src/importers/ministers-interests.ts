/**
 * List of Ministers' Interests (Cabinet Office / Independent Adviser on Ministerial Standards),
 * latest edition, read from its HTML version on GOV.UK (Content API, no key needed).
 *
 * Ministers are named in headings ("The Rt Hon Louise Haigh MP, First Secretary of State, ...").
 * The list has no member id, so each minister is matched to an MP or peer by name only:
 * every link is stored as INFERRED, and nothing is linked when the name fits nobody or more
 * than one person. Entries are stored as written; organisations are not guessed from them.
 */
import { createHash } from "node:crypto";
import { pool } from "../pipeline.js";
import { parseMinistersList } from "../lib/new-sources-parse.js";
import { loadDeclarations, fetchText, type Declaration } from "../lib/declarations.js";

const PUB = "https://www.gov.uk/api/content/government/publications/list-of-ministers-interests";

async function main() {
  console.log("List of Ministers' Interests");
  const pub = JSON.parse(await fetchText(PUB, "application/json"));
  const html = (pub.details?.attachments ?? []).find((a: { url?: string; content_type?: string }) => a.url?.startsWith("/government/") && !a.content_type);
  if (!html) throw new Error("No HTML edition found on the publication page");
  const page = JSON.parse(await fetchText(`https://www.gov.uk/api/content${html.url}`, "application/json"));
  const entries = parseMinistersList(page.details?.body ?? "");
  console.log(`${html.title}: ${entries.length} entries`);
  if (entries.length < 50) throw new Error("Fewer entries than expected; the page layout may have changed. Nothing imported.");
  const seen = new Map<string, number>();
  const items: Declaration[] = entries.map((e) => {
    const base = createHash("sha1").update([e.minister, e.category, e.text].join("|")).digest("hex").slice(0, 20);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return {
      externalId: n > 1 ? `${base}-${n}` : base,
      person: { kind: "name", name: e.minister },
      category: `Minister's interest: ${e.category}`,
      text: e.text,
      title: `Minister's interest (${e.category}): ${e.minister}`,
      date: null,
      raw: { edition: html.title, url: `https://www.gov.uk${html.url}`, ...e },
    };
  });
  await loadDeclarations(
    {
      sourceName: "List of Ministers' Interests (GOV.UK)",
      sourceType: "register_of_interests",
      sourceUrl: "https://www.gov.uk/government/publications/list-of-ministers-interests",
      externalIdType: "ministers_interest",
      parseVersion: "ministers_v1",
      retireUnseen: true,
    },
    items,
  );
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
