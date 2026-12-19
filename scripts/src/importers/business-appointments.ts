/**
 * Advice to former ministers under the government's Business Appointment Rules, as published
 * on GOV.UK by ACOBA (until it closed on 13 October 2025) and by the Independent Adviser on
 * Ministers' Interests (from then on). Read via the GOV.UK search and content APIs (no key).
 *
 * Only advice to former ministers is read. Each "Advice letter: <Name>, <Role>, <Employer>"
 * becomes one record. The former minister is matched to an MP or peer by name only, so the
 * person link is INFERRED (and left out when the name fits nobody or more than one person).
 * The employer is the organisation the letter's own title names.
 */
import { pool } from "../pipeline.js";
import { parseAdviceTitle, parseLetterTitle } from "../lib/new-sources-parse.js";
import { loadDeclarations, fetchText, sleep, type Declaration } from "../lib/declarations.js";

const ORGS = ["advisory-committee-on-business-appointments", "independent-adviser-on-ministers-interests"];

type Hit = { title: string; link: string; public_timestamp: string };

async function main() {
  console.log("Business appointment advice (former ministers)");
  const hits: Hit[] = [];
  for (const o of ORGS) {
    const j = JSON.parse(
      await fetchText(
        `https://www.gov.uk/api/search.json?filter_organisations=${o}&filter_content_store_document_type=decision&count=1000&fields=title,link,public_timestamp`,
        "application/json",
      ),
    );
    hits.push(...j.results);
  }
  const ministerial = hits.map((h) => ({ h, p: parseAdviceTitle(h.title) })).filter((x) => x.p);
  console.log(`${hits.length} advice publications, ${ministerial.length} for former ministers`);

  const items: Declaration[] = [];
  for (const { h, p } of ministerial) {
    const c = JSON.parse(await fetchText(`https://www.gov.uk/api/content${h.link}`, "application/json"));
    const letters = (c.details?.attachments ?? []).filter((a: { title?: string }) => /^advice letter:/i.test(a.title ?? ""));
    for (const a of letters) {
      const l = parseLetterTitle(a.title);
      if (!l) continue;
      items.push({
        externalId: a.url ?? `${h.link}#${a.title}`,
        person: { kind: "name", name: p!.name },
        category: "Business appointment advice",
        recordType: "business_appointment",
        text: `${p!.name} (former ${p!.formerRole.replace(/^former\s+/i, "")}) received advice on a new role: ${l.role}${l.employer ? `, ${l.employer}` : ""}.`,
        title: `Business appointment advice: ${p!.name} – ${l.role}${l.employer ? `, ${l.employer}` : ""}`,
        date: new Date(h.public_timestamp),
        org: l.employer ? { name: l.employer, nameScope: "business-appointments" } : null,
        raw: { publication: `https://www.gov.uk${h.link}`, letter: a.url ? (/^https?:\/\//.test(a.url) ? a.url : `https://www.gov.uk${a.url}`) : null, title: h.title, letterTitle: a.title },
      });
    }
    await sleep(Number(process.env.GOVUK_DELAY_MS ?? 120));
  }
  console.log(`${items.length} advice letters`);
  await loadDeclarations(
    {
      sourceName: "Business Appointment Rules advice to former ministers (GOV.UK)",
      sourceType: "other",
      sourceUrl: "https://www.gov.uk/search/all?organisations[]=independent-adviser-on-ministers-interests",
      externalIdType: "business_appointment_letter",
      parseVersion: "bar_v1",
    },
    items,
  );
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
