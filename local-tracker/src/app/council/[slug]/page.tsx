import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { notFound } from "next/navigation";

export default async function CouncilProfilePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const council = await prisma.council.findUnique({
    where: { slug },
    include: {
      wards: { orderBy: { name: "asc" } },
      committees: { orderBy: { name: "asc" } },
      people: { include: { ward: true }, take: 20 },
      sourceDocuments: { take: 10, orderBy: { publishedAt: "desc" } },
    },
  });

  if (!council) notFound();

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-bold text-slate-900">{council.name}</h1>
      <p className="mt-1 text-slate-600">
        {council.type ?? "Council"}
        {council.region ? ` · ${council.region}` : ""}
      </p>
      {council.website && (
        <a
          href={council.website}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-block text-sm text-slate-600 underline hover:text-slate-900"
        >
          Council website
        </a>
      )}

      <section className="mt-8">
        <h2 className="text-lg font-semibold text-slate-800">Wards</h2>
        <ul className="mt-2 flex flex-wrap gap-2">
          {council.wards.map((w) => (
            <li key={w.id}>
              <Link
                href={`/search?q=${encodeURIComponent(w.name)}&type=councillor`}
                className="rounded bg-slate-100 px-2 py-1 text-sm text-slate-700 hover:bg-slate-200"
              >
                {w.name}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold text-slate-800">Committees</h2>
        <ul className="mt-2 space-y-1">
          {council.committees.map((c) => (
            <li key={c.id}>
              <Link href={`/committee/${c.slug}`} className="text-slate-700 underline hover:text-slate-900">
                {c.name}
                {c.type ? ` (${c.type})` : ""}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold text-slate-800">Councillors</h2>
        <ul className="mt-2 space-y-1">
          {council.people.map((p) => (
            <li key={p.id}>
              <Link href={`/councillor/${p.slug}`} className="text-slate-700 underline hover:text-slate-900">
                {p.name}
                {p.party ? ` (${p.party})` : ""}
                {p.ward ? ` · ${p.ward.name}` : ""}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {council.sourceDocuments.length > 0 && (
        <section className="mt-8 border-t border-slate-200 pt-8">
          <h2 className="text-lg font-semibold text-slate-800">Sources</h2>
          <p className="mt-1 text-sm text-slate-500">Where this data comes from.</p>
          <ul className="mt-2 space-y-1">
            {council.sourceDocuments.map((s) => (
              <li key={s.id}>
                <Link href={`/source/${s.id}`} className="text-slate-700 underline hover:text-slate-900">
                  {s.title}
                  {s.publishedAt ? ` (${s.publishedAt.toISOString().slice(0, 10)})` : ""}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
