import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { notFound } from "next/navigation";

export default async function CommitteeProfilePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  const committee = await prisma.committee.findFirst({
    where: { slug },
    include: {
      council: true,
      memberships: { include: { person: { include: { ward: true } } } },
      meetings: { orderBy: { date: "desc" }, take: 15 },
      planningApplications: { take: 10 },
    },
  });

  if (!committee) notFound();

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-bold text-slate-900">{committee.name}</h1>
      <p className="mt-1 text-slate-600">
        {committee.type ?? "Committee"}
        {committee.council && (
          <>
            {" · "}
            <Link href={`/council/${committee.council.slug}`} className="underline hover:text-slate-900">
              {committee.council.name}
            </Link>
          </>
        )}
      </p>

      <section className="mt-8">
        <h2 className="text-lg font-semibold text-slate-800">Members</h2>
        <ul className="mt-2 space-y-1">
          {committee.memberships.map((m) => (
            <li key={m.id}>
              <Link href={`/councillor/${m.person.slug}`} className="text-slate-700 underline hover:text-slate-900">
                {m.person.name}
                {m.role ? ` (${m.role})` : ""}
                {m.person.ward ? ` · ${m.person.ward.name}` : ""}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {committee.meetings.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-semibold text-slate-800">Meetings</h2>
          <ul className="mt-2 space-y-2">
            {committee.meetings.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-slate-600">{m.date.toISOString().slice(0, 10)}</span>
                {m.title && <span>{m.title}</span>}
                {m.agendaUrl && (
                  <a href={m.agendaUrl} target="_blank" rel="noopener noreferrer" className="text-slate-600 underline hover:text-slate-900">
                    Agenda
                  </a>
                )}
                {m.minutesUrl && (
                  <a href={m.minutesUrl} target="_blank" rel="noopener noreferrer" className="text-slate-600 underline hover:text-slate-900">
                    Minutes
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {committee.planningApplications.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-semibold text-slate-800">Planning applications</h2>
          <ul className="mt-2 space-y-1">
            {committee.planningApplications.map((a) => (
              <li key={a.id}>
                <Link href={`/planning/${a.id}`} className="text-slate-700 underline hover:text-slate-900">
                  {a.ref}
                  {a.address ? ` — ${a.address}` : ""}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {committee.council && (
        <section className="mt-8 border-t border-slate-200 pt-8">
          <Link href={`/council/${committee.council.slug}`} className="text-slate-700 underline hover:text-slate-900">
            ← {committee.council.name}
          </Link>
        </section>
      )}
    </main>
  );
}
