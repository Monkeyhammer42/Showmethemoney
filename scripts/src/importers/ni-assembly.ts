import { calendarDate } from "@workspace/db/calendarDate";
/**
 * Northern Ireland Assembly Register of Members' Interests.
 * Source: NI Assembly open data (no key needed):
 *   https://data.niassembly.gov.uk/members.asmx/GetAllCurrentMembers
 *   https://data.niassembly.gov.uk/register.asmx/GetAllRegisteredInterests
 * People are matched by the Assembly's own PersonId (verified). Entry text is stored as written.
 */
import { createHash } from "node:crypto";
import { pool } from "../pipeline.js";
import { loadDeclarations, fetchText, type Declaration } from "../lib/declarations.js";

const BASE = "https://data.niassembly.gov.uk";

function decode(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&")
    .trim();
}

/** Flat XML list → objects (the Assembly's feeds are one level deep). */
export function parseFlatXml(xml: string, tag: string): Record<string, string>[] {
  const out: Record<string, string>[] = [];
  const re = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g");
  for (const m of xml.matchAll(re)) {
    const o: Record<string, string> = {};
    for (const f of m[1].matchAll(/<(\w+)>([\s\S]*?)<\/\1>/g)) o[f[1]] = decode(f[2]);
    out.push(o);
  }
  return out;
}

export function niDeclarations(members: Record<string, string>[], entries: Record<string, string>[]): Declaration[] {
  const byId = new Map(members.map((m) => [m.PersonId, m]));
  const seen = new Map<string, number>();
  return entries
    .filter((e) => e.PersonId && e.RegisterEntry)
    .map((e) => {
      const m = byId.get(e.PersonId);
      const name = m?.MemberFullDisplayName || e.MemberName;
      const base = createHash("sha1").update([e.PersonId, e.RegisterCategory, e.RegisterEntry, e.RegisterEntryStartDate ?? ""].join("|")).digest("hex").slice(0, 20);
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      return {
        externalId: n > 1 ? `${base}-${n}` : base,
        person: {
          kind: "ids" as const,
          name,
          chamber: "Northern Ireland Assembly",
          party: m?.PartyName,
          constituency: m?.ConstituencyName,
          ids: [{ type: "ni_assembly_person_id", value: e.PersonId }],
          nameScope: "niassembly:member",
        },
        category: `NI Assembly interest: ${e.RegisterCategory}`,
        text: e.RegisterEntry,
        title: `NI Assembly interest (${e.RegisterCategory}): ${name}`,
        date: calendarDate(e.RegisterEntryStartDate) ?? null,
        raw: e,
      };
    });
}

async function main() {
  console.log("Northern Ireland Assembly interests");
  const members = parseFlatXml(await fetchText(`${BASE}/members.asmx/GetAllCurrentMembers`, "text/xml"), "Member");
  const entries = parseFlatXml(await fetchText(`${BASE}/register.asmx/GetAllRegisteredInterests`, "text/xml"), "RegisteredInterest");
  console.log(`${members.length} members, ${entries.length} entries`);
  await loadDeclarations(
    {
      sourceName: "Northern Ireland Assembly Register of Members' Interests",
      sourceType: "register_of_interests",
      sourceUrl: `${BASE}/register.asmx/GetAllRegisteredInterests`,
      externalIdType: "ni_assembly_interest",
      parseVersion: "ni_v1",
      retireUnseen: true,
    },
    niDeclarations(members, entries),
  );
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
