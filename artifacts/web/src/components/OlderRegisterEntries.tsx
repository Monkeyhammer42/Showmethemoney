import { shortDate } from "@/lib/format";
import * as React from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ProfileCollapsibleSection } from "@/components/ProfileCollapsibleSection";
import { downloadCsv } from "@/lib/connections";
import { getOrganisationRoute, getPersonRoute } from "@/lib/routes";

type Entry = {
  id: number;
  person: { name: string; slug: string | null } | null;
  memberName: string;
  memberMatchedBy: string | null;
  category: string;
  kind: string;
  text: string;
  firstSeen: string | null;
  lastSeen: string | null;
  amount: number | null;
  organisation: { name: string; slug: string } | null;
  orgNameInText: string | null;
};

const day = (d: string | null) => (d ? shortDate(new Date(d)) : "date not given");
const Tag = ({ children }: { children: React.ReactNode }) => (
  <span className="ml-1 inline-block border border-dashed border-[#6f4d00] bg-[#fff7e0] px-1.5 py-0.5 text-xs font-bold text-[#6f4d00]">{children}</span>
);

/**
 * Older House of Commons register entries (2000 onwards) that are no longer on the current register,
 * from mySociety's all-time register. Shown only when there are some.
 */
export function OlderRegisterEntries({ type, slug }: { type: "person" | "organisation"; slug: string }) {
  const q = useQuery({
    queryKey: ["archived-interests", type, slug],
    queryFn: async () => {
      const r = await fetch(`/api/archived-interests/${type}/${encodeURIComponent(slug)}`);
      if (!r.ok) return { entries: [] as Entry[] };
      return (await r.json()).data as { entries: Entry[] };
    },
    staleTime: 5 * 60_000,
  });
  const [filter, setFilter] = React.useState("");
  const [shown, setShown] = React.useState(100);
  const all = q.data?.entries ?? [];
  if (!all.length) return null;
  const f = filter.trim().toLowerCase();
  const list = f ? all.filter((e) => `${e.text} ${e.category} ${e.memberName}`.toLowerCase().includes(f)) : all;
  const id = `older-${type}`;

  return (
    <section id="older-entries" className="scroll-mt-28">
      <ProfileCollapsibleSection
        title={`Older register entries (${all.length})`}
        subtitle={
          type === "person"
            ? "Entries in the Register of Members' Financial Interests from 2000 onwards that are no longer on the current register."
            : "Entries in MPs' Register of Members' Financial Interests from 2000 onwards that name this organisation and are no longer on the current register."
        }
        defaultOpen={false}
        contentClassName="space-y-4"
      >
        <dl className="grid gap-3 md:grid-cols-2">
          <div className="border-l-4 border-[#1d70b8] bg-[#f3f2f1] p-4 text-sm leading-relaxed">
            <dt className="font-bold">Why this is worth knowing</dt>
            <dd className="mt-1">
              Parliament&rsquo;s live register only shows what is declared now, so past jobs, gifts and trips drop out of sight. These entries show what was declared before, and when
              it first appeared on the register.
            </dd>
          </div>
          <div className="border-l-4 border-[#b58800] bg-[#fff7d6] p-4 text-sm leading-relaxed">
            <dt className="font-bold">What this cannot tell you</dt>
            <dd className="mt-1">
              The text is as the MP declared it, read from Parliament&rsquo;s published registers by mySociety. The same arrangement often appears several times as it was updated, so
              amounts here are not added up. {type === "person" ? "Links to organisation pages are made by matching the name in the text, so they may be wrong." : "These entries were matched to this page by the name in their text, so some may be about a different organisation with the same name."}{" "}
              Entries from before November 2000 are not included.
            </dd>
          </div>
        </dl>
        <div className="flex flex-wrap items-end gap-4 text-sm">
          <label className="font-bold" htmlFor={id}>
            Words in the entry
            <input id={id} className="mt-1 block border-2 border-[#0b0c0c] bg-white px-2 py-1 font-normal" value={filter} onChange={(e) => setFilter(e.target.value)} />
          </label>
          <button
            type="button"
            className="btn-bevel !py-1 text-sm"
            onClick={() =>
              downloadCsv(
                `older-register-entries-${slug}.csv`,
                ["First on the register", "Last on the register", "MP", "Category", "Entry", "Organisation page (matched by name only)"],
                list.map((e) => [e.firstSeen, e.lastSeen, e.person?.name ?? e.memberName, e.category, e.text, e.organisation?.name ?? ""]),
              )
            }
          >
            Download as CSV
          </button>
        </div>
        <p className="text-sm" role="status">
          {list.length === all.length ? `${all.length} entries, newest first.` : `${list.length} of ${all.length} entries match.`}
        </p>
        <ul className="divide-y divide-[#b1b4b6] border-y border-[#b1b4b6] text-sm">
          {list.slice(0, shown).map((e) => (
            <li key={e.id} className="py-2 leading-relaxed">
              <span className="font-bold">
                On the register {e.firstSeen === e.lastSeen ? `on ${day(e.firstSeen)}` : `from ${day(e.firstSeen)} to ${day(e.lastSeen)}`}
              </span>{" "}
              · {e.category}
              {type === "organisation" && (
                <span className="block">
                  {e.person?.slug ? (
                    <Link href={getPersonRoute(e.person.slug)} className="link font-bold">
                      {e.person.name}
                    </Link>
                  ) : (
                    <strong>{e.memberName}</strong>
                  )}
                  {e.memberMatchedBy === "name and dates" && <Tag>MP matched by name and dates</Tag>}
                </span>
              )}
              <span className="block break-words">{e.text}</span>
              {type === "person" && e.organisation && (
                <span className="block">
                  Names{" "}
                  <Link href={getOrganisationRoute(e.organisation.slug)} className="link">
                    {e.organisation.name}
                  </Link>
                  <Tag>Matched by name only</Tag>
                </span>
              )}
            </li>
          ))}
        </ul>
        {list.length > shown && (
          <button type="button" className="btn-bevel !py-1 text-sm" onClick={() => setShown((n) => n + 200)}>
            Show more ({list.length - shown} left)
          </button>
        )}
        <p className="text-xs text-[#505a5f]">
          Source: mySociety&rsquo;s all-time Register of Members&rsquo; Financial Interests (CC BY 4.0), built from the registers Parliament published.
        </p>
      </ProfileCollapsibleSection>
    </section>
  );
}
