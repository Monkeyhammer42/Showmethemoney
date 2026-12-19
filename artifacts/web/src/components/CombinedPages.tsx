import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getAdminSession } from "@/lib/adminSession";
import { adminFetch } from "@/lib/adminFetch";

type Page = {
  combineId: number;
  id: number;
  name: string;
  slug: string;
  basis: "companies_house" | "same_name";
  identifiers: string[];
  records: number;
  combinedAt: string;
};

/**
 * Shows which separately listed pages were brought together on this organisation's page, and why.
 * Same Companies House number = verified; same name = inferred (shown with the dashed tag).
 */
export function CombinedPages({ slug, name }: { slug: string; name: string }) {
  const qc = useQueryClient();
  const admin = !!getAdminSession();
  const q = useQuery({
    queryKey: ["combined-pages", slug],
    queryFn: async () => {
      const r = await fetch(`/api/organisations/${encodeURIComponent(slug)}/combined`);
      if (!r.ok) throw new Error("Could not load");
      return (await r.json()) as { pages: Page[] };
    },
    staleTime: 5 * 60_000,
  });
  const [msg, setMsg] = React.useState<string | null>(null);
  const pages = q.data?.pages ?? [];
  if (!pages.length) return null;
  const byName = pages.filter((p) => p.basis === "same_name").length;
  const byNumber = pages.length - byName;

  const undo = async (p: Page) => {
    if (!window.confirm(`Separate “${p.name}” from ${name} again? Its records go back to its own page, and the two will not be combined again.`)) return;
    const r = await adminFetch(`/api/admin/verification/organisation-combines/${p.combineId}/undo`, {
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
        {byNumber > 0 && ` ${byNumber} share the same Companies House number (verified).`}
        {byName > 0 && ` ${byName} have exactly the same name and are combined on that basis only (inferred).`}
      </p>
      <details className="mt-3">
        <summary className="cursor-pointer text-sm font-bold">Show the {pages.length} entries brought in, A to Z</summary>
        <ul className="mt-2 space-y-2">
          {pages.map((p) => (
            <li key={p.combineId} className={"border-l-4 pl-3 text-sm " + (p.basis === "same_name" ? "border-dashed border-[#6f4d00]" : "border-[#00703c]")}>
              <p className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-bold">{p.name}</span>
                {p.basis === "same_name" ? (
                  <span className="border border-dashed border-[#6f4d00] bg-[#fff7e0] px-1 text-xs font-bold text-[#6f4d00]">Matched by name only</span>
                ) : (
                  <span className="border border-[#00703c] bg-[#e6f4ec] px-1 text-xs font-bold text-[#00703c]">Same Companies House number</span>
                )}
              </p>
              <p className="text-[#3f474b]">
                {p.identifiers.length ? p.identifiers.join("; ") : "No source number"} · {p.records} {p.records === 1 ? "record" : "records"}
              </p>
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
            The Electoral Commission often gives the same body a new donor number, and other registers only give a name. Without
            combining, one body’s records and links are split across many pages.
          </p>
        </div>
        <div className="border-l-4 border-[#b58800] bg-[#fff7e0] p-3 text-sm">
          <p className="font-bold">What this cannot tell you</p>
          <p>
            A name match is not proof that two entries are the same body: links that come only from a name match are marked as inferred.
            People and individual donors are never combined by name.
          </p>
        </div>
      </div>
    </section>
  );
}
