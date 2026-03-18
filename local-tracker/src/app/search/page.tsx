import { prisma } from "@/lib/prisma";
import Link from "next/link";

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; type?: string }>;
}) {
  const { q = "", type } = await searchParams;
  const query = (q as string).trim().toLowerCase();

  let councils: { id: string; name: string; slug: string }[] = [];
  let people: { id: string; name: string; slug: string; party: string | null }[] = [];
  let committees: { id: string; name: string; slug: string }[] = [];
  let organisations: { id: string; name: string; slug: string }[] = [];

  if (query.length >= 1) {
    const filter = { contains: query, mode: "insensitive" as const };
    const slugFilter = query.replace(/\s+/g, "-");
    if (!type || type === "council") {
      councils = await prisma.council.findMany({
        where: {
          OR: [{ name: { contains: query, mode: "insensitive" } }, { slug: { contains: slugFilter, mode: "insensitive" } }],
        },
        select: { id: true, name: true, slug: true },
        take: 10,
      });
    }
    if (!type || type === "councillor") {
      people = await prisma.person.findMany({
        where: {
          OR: [{ name: { contains: query, mode: "insensitive" } }, { slug: { contains: slugFilter, mode: "insensitive" } }],
        },
        select: { id: true, name: true, slug: true, party: true },
        take: 10,
      });
    }
    if (!type || type === "committee") {
      committees = await prisma.committee.findMany({
        where: {
          OR: [{ name: { contains: query, mode: "insensitive" } }, { slug: { contains: slugFilter, mode: "insensitive" } }],
        },
        select: { id: true, name: true, slug: true },
        take: 10,
      });
    }
    if (!type || type === "organisation") {
      organisations = await prisma.organisation.findMany({
        where: {
          OR: [{ name: { contains: query, mode: "insensitive" } }, { slug: { contains: slugFilter, mode: "insensitive" } }],
        },
        select: { id: true, name: true, slug: true },
        take: 10,
      });
    }
  }

  const hasResults =
    councils.length > 0 ||
    people.length > 0 ||
    committees.length > 0 ||
    organisations.length > 0;

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-bold text-slate-900">Search</h1>

      <form className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center" method="get" action="/search">
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Name or keyword..."
          className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-slate-900 shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
        />
        <select
          name="type"
          defaultValue={type ?? ""}
          className="rounded-md border border-slate-300 px-3 py-2 text-slate-700"
        >
          <option value="">All types</option>
          <option value="council">Council</option>
          <option value="councillor">Councillor</option>
          <option value="committee">Committee</option>
          <option value="organisation">Organisation</option>
        </select>
        <button
          type="submit"
          className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          Search
        </button>
      </form>

      {query && !hasResults && (
        <p className="mt-6 text-slate-600">No results for &quot;{q}&quot;.</p>
      )}

      {hasResults && (
        <div className="mt-8 space-y-8">
          {councils.length > 0 && (
            <section>
              <h2 className="text-lg font-semibold text-slate-800">Councils</h2>
              <ul className="mt-2 space-y-1">
                {councils.map((c) => (
                  <li key={c.id}>
                    <Link href={`/council/${c.slug}`} className="text-slate-700 underline hover:text-slate-900">
                      {c.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {people.length > 0 && (
            <section>
              <h2 className="text-lg font-semibold text-slate-800">Councillors</h2>
              <ul className="mt-2 space-y-1">
                {people.map((p) => (
                  <li key={p.id}>
                    <Link href={`/councillor/${p.slug}`} className="text-slate-700 underline hover:text-slate-900">
                      {p.name}
                      {p.party ? ` (${p.party})` : ""}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {committees.length > 0 && (
            <section>
              <h2 className="text-lg font-semibold text-slate-800">Committees</h2>
              <ul className="mt-2 space-y-1">
                {committees.map((c) => (
                  <li key={c.id}>
                    <Link href={`/committee/${c.slug}`} className="text-slate-700 underline hover:text-slate-900">
                      {c.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {organisations.length > 0 && (
            <section>
              <h2 className="text-lg font-semibold text-slate-800">Organisations</h2>
              <ul className="mt-2 space-y-1">
                {organisations.map((o) => (
                  <li key={o.id}>
                    <Link href={`/organisation/${o.slug}`} className="text-slate-700 underline hover:text-slate-900">
                      {o.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </main>
  );
}
