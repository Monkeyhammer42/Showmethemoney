import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { notFound } from "next/navigation";

export default async function CouncillorProfilePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  const person = await prisma.person.findFirst({
    where: { slug },
    include: {
      council: true,
      ward: true,
      committeeMemberships: { include: { committee: true } },
      registerOfInterests: {
        include: { sourceDocument: true, organisation: true },
        orderBy: { declaredAt: "desc" },
      },
      attendanceRecords: {
        include: { meeting: { include: { committee: true } } },
      },
    },
  });

  if (!person) notFound();

  const byCommittee = person.attendanceRecords.reduce<
    Record<string, { present: number; total: number }>
  >((acc, r) => {
    const name = r.meeting.committee.name;
    if (!acc[name]) acc[name] = { present: 0, total: 0 };
    acc[name].total += 1;
    if (r.status === "present") acc[name].present += 1;
    return acc;
  }, {});

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-bold text-slate-900">{person.name}</h1>
      <p className="mt-1 text-slate-600">
        {person.party ?? "Independent"}
        {person.ward ? ` · ${person.ward.name}` : ""}
        {person.council ? ` · ${person.council.name}` : ""}
      </p>

      <section className="mt-8">
        <h2 className="text-lg font-semibold text-slate-800">Committees</h2>
        <ul className="mt-2 space-y-1">
          {person.committeeMemberships.map((m) => (
            <li key={m.id}>
              <Link href={`/committee/${m.committee.slug}`} className="text-slate-700 underline hover:text-slate-900">
                {m.committee.name}
                {m.role ? ` (${m.role})` : ""}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {Object.keys(byCommittee).length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-semibold text-slate-800">Attendance</h2>
          <div className="mt-2 overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-slate-600">
                  <th className="py-2 pr-4">Committee</th>
                  <th className="py-2 pr-4">Attended</th>
                  <th className="py-2">%</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(byCommittee).map(([name, { present, total }]) => (
                  <tr key={name} className="border-b border-slate-100">
                    <td className="py-2 pr-4">{name}</td>
                    <td className="py-2 pr-4">{present} / {total}</td>
                    <td className="py-2">{total ? Math.round((present / total) * 100) : 0}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {person.registerOfInterests.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-semibold text-slate-800">Declared interests</h2>
          <p className="mt-1 text-sm text-slate-500">From published registers. Source-linked.</p>
          <ul className="mt-2 space-y-2">
            {person.registerOfInterests.map((r) => (
              <li key={r.id} className="rounded border border-slate-200 bg-white p-3">
                <span className="font-medium text-slate-700">{r.category ?? "Interest"}</span>
                {r.description && <p className="mt-1 text-slate-600">{r.description}</p>}
                {r.organisation && (
                  <Link href={`/organisation/${r.organisation.slug}`} className="mt-1 inline-block text-sm text-slate-600 underline hover:text-slate-900">
                    {r.organisation.name}
                  </Link>
                )}
                <Link href={`/source/${r.sourceDocumentId}`} className="mt-1 block text-xs text-slate-500 underline hover:text-slate-700">
                  Source: {r.sourceDocument.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-8 border-t border-slate-200 pt-8">
        <h2 className="text-lg font-semibold text-slate-800">Council</h2>
        {person.council && (
          <Link href={`/council/${person.council.slug}`} className="text-slate-700 underline hover:text-slate-900">
            {person.council.name}
          </Link>
        )}
      </section>
    </main>
  );
}
