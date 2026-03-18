import Link from "next/link";

export default function HomePage() {
  return (
    <main className="mx-auto max-w-4xl px-4 py-12">
      <h1 className="text-3xl font-bold text-slate-900">
        Local Influence Tracker
      </h1>
      <p className="mt-2 text-slate-600">
        See who represents you and how local decisions are made.
      </p>

      <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
        <Link
          href="/who-represents-me"
          className="inline-flex items-center justify-center rounded-md bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
        >
          Enter your postcode →
        </Link>
        <Link
          href="/search"
          className="inline-flex items-center justify-center rounded-md border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Search councillors, councils, committees
        </Link>
      </div>

      <section className="mt-12 border-t border-slate-200 pt-8">
        <h2 className="text-lg font-semibold text-slate-900">What we show</h2>
        <ul className="mt-2 list-inside list-disc space-y-1 text-slate-600">
          <li>Councils, wards, and councillors</li>
          <li>Committees and meeting attendance</li>
          <li>Registers of interests (source-linked)</li>
          <li>Planning applications and committees</li>
          <li>Relationships backed by evidence</li>
        </ul>
        <p className="mt-4 text-sm text-slate-500">
          <Link href="/methodology" className="underline hover:text-slate-700">
            Methodology and disclaimer
          </Link>
        </p>
      </section>
    </main>
  );
}
