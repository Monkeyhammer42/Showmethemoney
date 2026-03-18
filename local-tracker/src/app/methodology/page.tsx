export default function MethodologyPage() {
  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-bold text-slate-900">Methodology & disclaimer</h1>

      <section className="mt-6 prose prose-slate max-w-none">
        <h2 className="text-lg font-semibold text-slate-800">How we collect data</h2>
        <p className="text-slate-600">
          We use published council data: registers of interests, meeting minutes, planning notices, and similar documents.
          Data is linked to source documents so you can verify it. We do not infer or accuse; we surface relationships
          and sources only.
        </p>

        <h2 className="mt-6 text-lg font-semibold text-slate-800">Neutrality</h2>
        <p className="text-slate-600">
          Declaring an interest is normal and required. Showing that a councillor has declared a link to an organisation
          is not an accusation of wrongdoing. We describe patterns only (e.g. &quot;2 planning committee members have
          declared property-related roles&quot;) and do not frame data as corruption or misconduct.
        </p>

        <h2 className="mt-6 text-lg font-semibold text-slate-800">Limitations</h2>
        <p className="text-slate-600">
          Coverage depends on what we have ingested. Registers and minutes may be incomplete or out of date. If you
          spot an error, use the contact or correction flow when available.
        </p>

        <h2 className="mt-6 text-lg font-semibold text-slate-800">Where the data comes from</h2>
        <p className="text-slate-600">
          Each page that shows data should list the sources (e.g. register of interests, committee minutes). Follow
          those links to the original documents.
        </p>
      </section>
    </main>
  );
}
