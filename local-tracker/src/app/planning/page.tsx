import { prisma } from "@/lib/prisma";
import Link from "next/link";

export default async function PlanningIndexPage() {
  const applications = await prisma.planningApplication.findMany({
    include: { council: true, committee: true, developer: true },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-bold text-slate-900">Planning applications</h1>
      <p className="mt-1 text-slate-600">
        Track applications, committees, and declared interests. Evidence-backed; no accusations.
      </p>

      <ul className="mt-6 space-y-3">
        {applications.map((a) => (
          <li key={a.id} className="rounded border border-slate-200 bg-white p-4">
            <Link href={`/planning/${a.id}`} className="font-medium text-slate-900 underline hover:text-slate-700">
              {a.ref}
            </Link>
            {a.address && <p className="mt-1 text-slate-600">{a.address}</p>}
            <p className="mt-1 text-sm text-slate-500">
              {a.council?.name}
              {a.committee && ` · ${a.committee.name}`}
              {a.developer && ` · Developer: ${a.developer.name}`}
            </p>
          </li>
        ))}
      </ul>

      {applications.length === 0 && (
        <p className="mt-6 text-slate-600">No planning applications in the database yet. Run the seed to add demo data.</p>
      )}
    </main>
  );
}
