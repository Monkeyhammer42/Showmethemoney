import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { getAdminSession } from "@/lib/adminSession";
import { adminFetch } from "@/lib/adminFetch";

type Page = {
  combineId: number;
  id: number;
  name: string;
  slug: string;
  basis: "companies_house" | "same_name" | "name_variant" | "acronym" | "donor_name" | "person_checked";
  strength?: "verified" | "inferred";
  reasons?: string[];
  identifiers: string[];
  records: number;
  combinedAt: string;
};

const verified = (p: Page) => p.basis === "companies_house" || (p.basis === "person_checked" && p.strength === "verified");

function Tag({ p }: { p: Page }) {
  if (verified(p)) {
    return (
      <span className="border border-[#00703c] bg-[#e6f4ec] px-1 text-xs font-bold text-[#00703c]">
        {p.basis === "companies_house" ? "Same Companies House number" : "Same official number"}
      </span>
    );
  }
  const label =
    p.basis === "same_name" || p.basis === "donor_name"
      ? "Matched by name only"
      : p.basis === "acronym"
        ? "Matched by short name in brackets (inferred)"
        : p.basis === "name_variant"
          ? "Checked: name written differently (inferred)"
          : "Checked against official records (inferred)";
  return <span className="border border-dashed border-[#6f4d00] bg-[#fff7e0] px-1 text-xs font-bold text-[#6f4d00]">{label}</span>;
}

/**
 * Shows which separately listed pages were brought together on this page, and why.
 * Verified: the same official number. Inferred (dashed tag): a name match, or the duplicate
 * checker's look-up in official records, with its reasons.
 */
export function CombinedPages({ slug, name, kind = "organisation" }: { slug: string; name: string; kind?: "organisation" | "person" }) {
  const qc = useQueryClient();
  const admin = !!getAdminSession();
  const base = kind === "person" ? "people" : "organisations";
  const q = useQuery({
    queryKey: ["combined-pages", kind, slug],
    queryFn: async () => {
      const r = await fetch(`/api/${base}/${encodeURIComponent(slug)}/combined`);
      if (!r.ok) throw new Error("Could not load");
      return (await r.json()) as { pages: Page[] };
    },
    staleTime: 5 * 60_000,
  });
  const [msg, setMsg] = React.useState<string | null>(null);
  const pages = q.data?.pages ?? [];
  if (!pages.length) return null;
  const byNumber = pages.filter(verified).length;
  const byName = pages.filter((p) => p.basis === "same_name").length;
  const byDonorName = pages.filter((p) => p.basis === "donor_name").length;
  const byAcronym = pages.filter((p) => p.basis === "acronym").length;
  const checked = pages.length - byNumber - byName - byDonorName - byAcronym;

  const undo = async (p: Page) => {
    if (!window.confirm(`Separate “${p.name}” from ${name} again? Its records go back to its own page, and the two will not be combined again.`)) return;
    const path = kind === "person" ? "person-combines" : "organisation-combines";
    const r = await adminFetch(`/api/admin/verification/${path}/${p.combineId}/undo`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ note: "Marked as different on the profile page" }),
    });
    const j = await r.json().catch(() => ({}));
    setMsg(r.ok ? `Separated “${p.name}”.` : `Not separated: ${j.error ?? r.statusText}`);
    qc.invalidateQueries();
  };

  return (
    <section aria-labelledby="combined-heading" className="win my-6 p-4">
      <h2 id="combined-heading" className="text-lg font-bold">
        This page brings together {pages.length + 1} pages
      </h2>
      <p className="mt-1 max-w-3xl text-sm text-[#3f474b]">
        The sources list {name} under {pages.length + 1} separate entries. They are shown here as one.
        {byNumber > 0 && ` ${byNumber} ${byNumber === 1 ? "shares" : "share"} the same official number (verified).`}
        {byName > 0 && ` ${byName} ${byName === 1 ? "has" : "have"} exactly the same name and ${byName === 1 ? "is" : "are"} combined on that basis only (inferred).`}
        {byDonorName > 0 &&
          ` ${byDonorName} ${byDonorName === 1 ? "is an individual donor entry" : "are individual donor entries"} with the same name (once capitals, punctuation and titles such as Mr are ignored) and the same donor type, combined on that basis only (inferred).`}
        {byAcronym > 0 && ` ${byAcronym} ${byAcronym === 1 ? "is" : "are"} the same name written as a short form in brackets (inferred).`}
        {checked > 0 && ` ${checked} ${checked === 1 ? "was" : "were"} looked up in official records, which agree they are the same (inferred: no single number joins them).`}
      </p>
      <details className="mt-3">
        <summary className="cursor-pointer text-sm font-bold">{pages.length === 1 ? "Show the entry brought in, and why" : `Show the ${pages.length} entries brought in, and why`}</summary>
        <ul className="mt-2 space-y-3">
          {pages.map((p) => (
            <li key={p.combineId} className={"border-l-4 pl-3 text-sm " + (verified(p) ? "border-[#00703c]" : "border-dashed border-[#6f4d00]")}>
              <p className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-bold">{p.name}</span>
                <Tag p={p} />
              </p>
              <p className="text-[#3f474b]">
                {p.identifiers.length ? p.identifiers.join("; ") : "No source number"} · {p.records} {p.records === 1 ? "record" : "records"}
              </p>
              {!!p.reasons?.length && (
                <ul className="mt-1 list-disc pl-5 text-[#0b0c0c]">
                  {p.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              )}
              {admin && (
                <button type="button" className="btn-bevel mt-1 !py-0.5 text-xs" onClick={() => undo(p)}>
                  These are different: separate again
                </button>
              )}
            </li>
          ))}
        </ul>
      </details>
      {msg && (
        <p className="mt-2 text-sm" role="status">
          {msg}
        </p>
      )}
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div className="border-l-4 border-[#1d70b8] bg-[#f3f2f1] p-3 text-sm">
          <p className="font-bold">Why this is worth knowing</p>
          <p>
            {kind === "person"
              ? "Different registers list the same politician separately: for example as an MP, later as an MSP, and again when the Electoral Commission records donations to them. Without combining, their records and links are split across pages."
              : byDonorName > 0
                ? "The Electoral Commission often gives the same person a new donor number for each party or person they give to. Without combining, their donations and links are split across many pages."
                : "The Electoral Commission often gives the same body a new donor number, and other registers only give a name. Without combining, one body’s records and links are split across many pages."}
          </p>
        </div>
        <div className="border-l-4 border-[#b58800] bg-[#fff7e0] p-3 text-sm">
          <p className="font-bold">What this cannot tell you</p>
          <p>
            Only a shared official number proves two entries are the same. Combines marked inferred rest on official records agreeing (name, office, party,
            dates), and links that depend on them are shown as inferred. Individual donors are combined only when the name (ignoring capitals, punctuation and titles such as Mr or Sir) and the donor type are exactly the same; that is a name match, so it is inferred. Near matches are never combined.{" "}
            <Link href="/duplicate-checks" className="link">
              See every duplicate check
            </Link>
            .
          </p>
        </div>
      </div>
    </section>
  );
}
