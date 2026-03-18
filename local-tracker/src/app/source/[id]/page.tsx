import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { notFound } from "next/navigation";

export default async function SourceDocumentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const source = await prisma.sourceDocument.findUnique({
    where: { id },
    include: {
      council: true,
      registerOfInterests: { include: { person: true, organisation: true } },
      relationshipEdges: true,
      planningApplications: { include: { council: true } },
    },
  });

  if (!source) notFound();

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-bold text-slate-900">{source.title}</h1>
      <p className="mt-1 text-slate-600">
        {source.type ?? "Document"}
        {source.council && ` · ${source.council.name}`}
        {source.publishedAt && ` · ${source.publishedAt.toISOString().slice(0, 10)}`}
      </p>
      {source.url && (
        <a
          href={source.url}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-block text-sm text-slate-600 underline hover:text-slate-900"
        >
          View original
        </a>
      )}
      {source.excerpt && (
        <p className="mt-4 rounded border border-slate-200 bg-slate-50 p-4 text-slate-700">
          {source.excerpt}
        </p>
      )}

      {(source.registerOfInterests.length > 0 ||
        source.relationshipEdges.length > 0 ||
        source.planningApplications.length > 0) && (
        <section className="mt-8">
          <h2 className="text-lg font-semibold text-slate-800">Linked in this document</h2>
          <ul className="mt-2 space-y-2">
            {source.registerOfInterests.map((r) => (
              <li key={r.id}>
                <Link href={`/councillor/${r.person.slug}`} className="underline hover:text-slate-900">
                  {r.person.name}
                </Link>
                {r.organisation && (
                  <>
                    {" — "}
                    <Link href={`/organisation/${r.organisation.slug}`} className="underline hover:text-slate-900">
                      {r.organisation.name}
                    </Link>
                  </>
                )}
              </li>
            ))}
            {source.planningApplications.map((a) => (
              <li key={a.id}>
                <Link href={`/planning/${a.id}`} className="underline hover:text-slate-900">
                  Planning {a.ref}
                  {a.council ? ` (${a.council.name})` : ""}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
