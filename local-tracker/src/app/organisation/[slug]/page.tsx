import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { notFound } from "next/navigation";

export default async function OrganisationProfilePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  const org = await prisma.organisation.findUnique({
    where: { slug },
    include: {
      planningApplications: { include: { council: true, committee: true } },
      registerOfInterests: { include: { person: true, sourceDocument: true } },
    },
  });

  if (!org) notFound();

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-bold text-slate-900">{org.name}</h1>
      <p className="mt-1 text-slate-600">{org.type ?? "Organisation"}</p>

      {org.planningApplications.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-semibold text-slate-800">Planning applications</h2>
          <ul className="mt-2 space-y-1">
            {org.planningApplications.map((a) => (
              <li key={a.id}>
                <Link href={`/planning/${a.id}`} className="text-slate-700 underline hover:text-slate-900">
                  {a.ref}
                  {a.address ? ` — ${a.address}` : ""}
                  {a.council ? ` (${a.council.name})` : ""}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {org.registerOfInterests.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-semibold text-slate-800">Councillors with declared links</h2>
          <p className="mt-1 text-sm text-slate-500">From registers of interests. Source-linked.</p>
          <ul className="mt-2 space-y-2">
            {org.registerOfInterests.map((r) => (
              <li key={r.id} className="rounded border border-slate-200 bg-white p-3">
                <Link href={`/councillor/${r.person.slug}`} className="font-medium text-slate-700 underline hover:text-slate-900">
                  {r.person.name}
                </Link>
                {r.description && <p className="mt-1 text-slate-600">{r.description}</p>}
                <Link href={`/source/${r.sourceDocumentId}`} className="mt-1 block text-xs text-slate-500 underline hover:text-slate-700">
                  Source: {r.sourceDocument.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {org.planningApplications.length === 0 && org.registerOfInterests.length === 0 && (
        <p className="mt-6 text-slate-600">No linked applications or declared interests yet.</p>
      )}
    </main>
  );
}
