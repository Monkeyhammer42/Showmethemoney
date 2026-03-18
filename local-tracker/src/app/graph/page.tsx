import { prisma } from "@/lib/prisma";
import Link from "next/link";

export default async function GraphExplorerPage() {
  const councils = await prisma.council.findMany({
    include: {
      committees: { take: 5 },
      people: { take: 10 },
    },
  });

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-bold text-slate-900">Graph explorer</h1>
      <p className="mt-1 text-slate-600">
        Council → Committees → Councillors → Organisations. Edges are source-backed.
      </p>

      <div className="mt-8 space-y-8">
        {councils.map((council) => (
          <section key={council.id} className="rounded-lg border border-slate-200 bg-white p-6">
            <Link href={`/council/${council.slug}`} className="text-lg font-semibold text-slate-900 underline hover:text-slate-700">
              {council.name}
            </Link>
            <ul className="mt-4 space-y-2 pl-4">
              {council.committees.map((c) => (
                <li key={c.id}>
                  <Link href={`/committee/${c.slug}`} className="text-slate-700 underline hover:text-slate-900">
                    {c.name}
                  </Link>
                  <ul className="ml-4 mt-1 space-y-0.5 text-sm text-slate-600">
                    {council.people.slice(0, 3).map((p) => (
                      <li key={p.id}>
                        <Link href={`/councillor/${p.slug}`} className="underline hover:text-slate-800">
                          {p.name}
                        </Link>
                      </li>
                    ))}
                    {council.people.length > 3 && (
                      <li>+{council.people.length - 3} more councillors</li>
                    )}
                  </ul>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <p className="mt-8 text-sm text-slate-500">
        A full interactive graph (e.g. force-directed) can be added later. For now, browse by council above.
      </p>
    </main>
  );
}
