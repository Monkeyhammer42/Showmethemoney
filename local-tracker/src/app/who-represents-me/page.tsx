import { prisma } from "@/lib/prisma";
import Link from "next/link";

export default async function WhoRepresentsMePage({
  searchParams,
}: {
  searchParams: Promise<{ postcode?: string }>;
}) {
  const { postcode: raw } = await searchParams;
  const postcode = raw?.replace(/\s/g, "").toUpperCase().trim();

  let ward: { id: string; name: string; slug: string; council: { id: string; name: string; slug: string } } | null = null;
  let people: { id: string; name: string; slug: string; party: string | null; committeeMemberships: { committee: { name: string } }[] }[] = [];

  if (postcode && postcode.length >= 5) {
    const record = await prisma.postcode.findUnique({
      where: { postcode },
      include: { ward: { include: { council: true } } },
    });
    if (record) {
      ward = {
        id: record.ward.id,
        name: record.ward.name,
        slug: record.ward.slug,
        council: record.ward.council,
      };
      people = await prisma.person.findMany({
        where: { wardId: record.wardId },
        include: {
          committeeMemberships: { include: { committee: true } },
        },
      });
    }
  }

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-bold text-slate-900">Who represents me?</h1>
      <p className="mt-1 text-slate-600">Enter your postcode to see your ward and councillors.</p>

      <form className="mt-6 flex gap-2" method="get" action="/who-represents-me">
        <input
          type="text"
          name="postcode"
          defaultValue={raw}
          placeholder="e.g. CT6 5DL"
          className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-slate-900 shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
        />
        <button
          type="submit"
          className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          Look up
        </button>
      </form>

      {postcode && postcode.length >= 5 && !ward && (
        <p className="mt-6 text-slate-600">We don’t have data for postcode &quot;{postcode}&quot; yet. Try Canterbury area (e.g. CT6 5DL).</p>
      )}

      {ward && (
        <div className="mt-8 rounded-lg border border-slate-200 bg-white p-6">
          <h2 className="text-lg font-semibold text-slate-800">Your council</h2>
          <Link href={`/council/${ward.council.slug}`} className="text-slate-700 underline hover:text-slate-900">
            {ward.council.name}
          </Link>
          <h2 className="mt-4 text-lg font-semibold text-slate-800">Your ward</h2>
          <p className="text-slate-700">{ward.name}</p>
          <h2 className="mt-4 text-lg font-semibold text-slate-800">Your councillors</h2>
          <ul className="mt-2 space-y-2">
            {people.map((p) => (
              <li key={p.id}>
                <Link href={`/councillor/${p.slug}`} className="font-medium text-slate-700 underline hover:text-slate-900">
                  {p.name}
                  {p.party ? ` (${p.party})` : ""}
                </Link>
                {p.committeeMemberships.length > 0 && (
                  <p className="text-sm text-slate-600">
                    Committees: {p.committeeMemberships.map((m) => m.committee.name).join(", ")}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </main>
  );
}
