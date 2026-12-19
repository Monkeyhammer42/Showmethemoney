import * as React from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { CHECKS } from "@/pages/CrossChecks";

type Count = { count: number; unit: string; extra?: string };

const CARDS: { id: string; title: string; text: string; link: string }[] = [
  {
    id: "donors-suppliers",
    title: "Donors that also hold government contracts",
    text: "Organisations that gave political donations and also appear as suppliers on public contracts.",
    link: "See donors that also hold government contracts",
  },
  {
    id: "late-registrations",
    title: "MPs' interests registered after the 28-day deadline",
    text: "Entries where the MP's own register shows more than 28 days between receiving something and registering it.",
    link: "See interests registered after the deadline",
  },
  {
    id: "revolving-door",
    title: "Former ministers' new roles linked to earlier dealings",
    text: "New jobs approved by ACOBA, set beside earlier ministerial meetings and contracts involving the same employer.",
    link: "See former ministers' new roles",
  },
  {
    id: "meetings-contracts",
    title: "Organisations that met a department and hold its contracts",
    text: "Ministerial meetings and public contracts that involve the same organisation and the same department.",
    link: "See organisations that met a department and hold its contracts",
  },
];

function CountLine({ id }: { id: string }) {
  const q = useQuery({
    queryKey: ["cross-check-count", id],
    queryFn: async () => {
      const r = await fetch(`/api/cross-checks/${id}/count`);
      if (!r.ok) throw new Error("Could not count");
      const j = await r.json();
      return (j.data ?? j) as Count;
    },
    staleTime: 10 * 60_000,
    retry: 1,
  });
  if (q.isPending)
    return (
      <p role="status" className="text-base text-[#505a5f]">
        Counting…
      </p>
    );
  if (q.isError || !q.data) return null;
  const c = q.data;
  return (
    <p className="text-base">
      <strong className="block text-3xl font-bold text-[#0b0c0c]">{c.count.toLocaleString("en-GB")}</strong>
      <span className="text-[#3f474b]">
        {c.unit}
        {c.extra ? ` ${c.extra}` : ""}
      </span>
    </p>
  );
}

/** The main cross-checks, each with a live count from the data. */
export function CrossCheckCards() {
  return (
    <>
      <ul className="grid gap-4 sm:grid-cols-2">
        {CARDS.map((c) => (
          <li key={c.id} className="flex flex-col border-2 border-[#0b0c0c] bg-white p-4">
            <h3 className="text-lg font-bold leading-snug">{c.title}</h3>
            <div className="mt-3 min-h-[3.5rem]">
              <CountLine id={c.id} />
            </div>
            <p className="mt-2 text-[#3f474b]">{c.text}</p>
            <Link href={`/cross-checks/${c.id}`} className="link mt-3 font-bold">
              {c.link}
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-5">
        <Link href="/cross-checks" className="link inline-flex items-center gap-1 font-bold">
          See all {CHECKS.length} cross-checks <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </p>
    </>
  );
}
