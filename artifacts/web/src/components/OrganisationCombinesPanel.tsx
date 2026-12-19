import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Card } from "@/components/shared";
import { adminFetch } from "@/lib/adminFetch";

type Item = {
  id: number;
  basis: "companies_house" | "same_name";
  kept_id: number;
  kept_name: string;
  kept_slug: string;
  merged_id: number;
  merged_name: string;
  merged_type: string | null;
};

/** Every combined organisation page, A to Z, with "These are different" to separate a pair again. */
export function OrganisationCombinesPanel() {
  const qc = useQueryClient();
  const [basis, setBasis] = useState<"" | "same_name" | "companies_house">("same_name");
  const [q, setQ] = useState("");
  const [offset, setOffset] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const data = useQuery({
    queryKey: ["admin-org-combines", basis, q, offset],
    queryFn: async () => {
      const p = new URLSearchParams({ limit: "50", offset: String(offset) });
      if (basis) p.set("basis", basis);
      if (q.trim()) p.set("q", q.trim());
      const r = await adminFetch(`/api/admin/verification/organisation-combines?${p}`);
      if (!r.ok) throw new Error("Could not load");
      return (await r.json()) as { total: number; items: Item[] };
    },
  });
  const undo = async (it: Item) => {
    if (!window.confirm(`Separate “${it.merged_name}” (${it.merged_id}) from “${it.kept_name}” (${it.kept_id})? They will not be combined again.`)) return;
    const r = await adminFetch(`/api/admin/verification/organisation-combines/${it.id}/undo`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ note: "Marked as different on the admin page" }),
    });
    const j = await r.json().catch(() => ({}));
    setMsg(r.ok ? `Separated ${it.merged_name} (${it.merged_id}).` : `Not separated: ${j.error ?? r.statusText}`);
    qc.invalidateQueries();
  };
  const total = data.data?.total ?? 0;
  return (
    <Card className="p-4">
      <h2 className="text-lg font-bold">Combined organisation pages</h2>
      <p className="mt-1 text-sm text-[#3f474b]">
        Pages combined automatically after each import: same Companies House number (verified), or exactly the same name where the
        Electoral Commission lists the body as an organisation, never an individual (inferred). Check the name matches; “These are
        different” separates a pair for good.
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="text-sm">
          Basis{" "}
          <select className="border-2 border-[#0b0c0c] px-2 py-1" value={basis} onChange={(e) => (setBasis(e.target.value as typeof basis), setOffset(0))}>
            <option value="same_name">Same name (inferred)</option>
            <option value="companies_house">Same Companies House number</option>
            <option value="">All</option>
          </select>
        </label>
        <label className="text-sm">
          Name{" "}
          <input className="border-2 border-[#0b0c0c] px-2 py-1" value={q} onChange={(e) => (setQ(e.target.value), setOffset(0))} />
        </label>
        <span className="text-sm" aria-live="polite">
          {total} combined
        </span>
      </div>
      {msg && (
        <p className="mt-2 text-sm" role="status">
          {msg}
        </p>
      )}
      <ul className="mt-3 divide-y divide-[#e5e6e7]">
        {data.data?.items.map((it) => (
          <li key={it.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span>
              <Link href={`/organisation/${it.kept_slug}`} className="link font-bold">
                {it.kept_name}
              </Link>{" "}
              ({it.kept_id}) ← {it.merged_name} ({it.merged_id}
              {it.merged_type ? `, ${it.merged_type}` : ""})
            </span>
            <button type="button" className="btn-bevel !py-0.5 text-xs" onClick={() => undo(it)}>
              These are different
            </button>
          </li>
        ))}
      </ul>
      {total > 50 && (
        <div className="mt-3 flex gap-2">
          <button type="button" className="btn-bevel !py-1 text-sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>
            Previous
          </button>
          <button type="button" className="btn-bevel !py-1 text-sm" disabled={offset + 50 >= total} onClick={() => setOffset(offset + 50)}>
            Next
          </button>
          <span className="self-center text-sm">
            {offset + 1}–{Math.min(total, offset + 50)} of {total}
          </span>
        </div>
      )}
    </Card>
  );
}
