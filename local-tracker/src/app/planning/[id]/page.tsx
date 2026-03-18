import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { notFound } from "next/navigation";

export default async function PlanningApplicationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const app = await prisma.planningApplication.findUnique({
    where: { id },
    include: {
      council: true,
      committee: {
        include: { memberships: { include: { person: { include: { registerOfInterests: { include: { organisation: true, sourceDocument: true } } } } } },
      },
      developer: true,
      sourceDocument: true,
    },
  });

  if (!app) notFound();

  const membersWithInterests =
    app.committee?.memberships
      .filter((m) => m.person.registerOfInterests.length > 0)
      .map((m) => ({ person: m.person, interests: m.person.registerOfInterests })) ?? [];

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-bold text-slate-900">Planning application {app.ref}</h1>
      {app.address && <p className="mt-1 text-slate-600">{app.address}</p>}
      <p className="mt-1 text-sm text-slate-500">
        {app.council?.name}
        {app.status && ` · ${app.status}`}
      </p>

      {app.developer && (
        <section className="mt-6">
          <h2 className="text-lg font-semibold text-slate-800">Developer</h2>
          <Link href={`/organisation/${app.developer.slug}`} className="text-slate-700 underline hover:text-slate-900">
            {app.developer.name}
          </Link>
        </section>
      )}

      {app.committee && (
        <section className="mt-6">
          <h2 className="text-lg font-semibold text-slate-800">Committee</h2>
          <Link href={`/committee/${app.committee.slug}`} className="text-slate-700 underline hover:text-slate-900">
            {app.committee.name}
          </Link>
          <h3 className="mt-3 font-medium text-slate-700">Members</h3>
          <ul className="mt-1 space-y-1">
            {app.committee.memberships.map((m) => (
              <li key={m.id}>
                <Link href={`/councillor/${m.person.slug}`} className="underline hover:text-slate-900">
                  {m.person.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(membersWithInterests.some((m) => m.interests.length > 0)) && (
        <section className="mt-6 rounded border border-amber-200 bg-amber-50 p-4">
          <h2 className="text-lg font-semibold text-slate-800">Declared links (descriptive)</h2>
          <p className="mt-1 text-sm text-slate-600">
            The following councillors have declared interests that mention organisations. We do not suggest wrongdoing.
          </p>
          <ul className="mt-3 space-y-2">
            {membersWithInterests
              .filter((m) => m.interests.length > 0)
              .map((m) => (
                <li key={m.person.id}>
                  <Link href={`/councillor/${m.person.slug}`} className="font-medium underline hover:text-slate-900">
                    {m.person.name}
                  </Link>
                  <ul className="ml-4 mt-1 text-sm text-slate-600">
                    {m.interests.map((r) => (
                      <li key={r.id}>
                        {r.description}
                        {r.organisation && ` — ${r.organisation.name}`}
                        {" · "}
                        <Link href={`/source/${r.sourceDocumentId}`} className="underline">Source</Link>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
          </ul>
        </section>
      )}

      {app.sourceDocument && (
        <section className="mt-6">
          <h2 className="text-lg font-semibold text-slate-800">Source</h2>
          <Link href={`/source/${app.sourceDocument.id}`} className="text-slate-700 underline hover:text-slate-900">
            {app.sourceDocument.title}
          </Link>
        </section>
      )}
    </main>
  );
}
