/**
 * Public contract awards from Contracts Finder (OCDS search API, no key needed).
 *
 * Only awards to a supplier that the site already holds as an organisation with the SAME
 * Companies House number are kept (verified match on the number, never on the name).
 * The buyer (the public body) is stored as an organisation too.
 * Contact names, emails and phone numbers in the notices are not stored.
 *
 * Env: CONTRACTS_FROM (YYYY-MM-DD; default: 8 days before the last successful run, or 2 years
 *      back on the first run), CONTRACTS_TO (default today)
 */
import {
  getOrCreateSource,
  findOrCreateOrganisation,
  fetchAndStoreRaw,
  upsertCanonicalRecord,
  linkEntity,
  touchSourceSuccess,
  pool,
} from "../pipeline.js";
import { createIngestionRun, updateIngestionRunStatus } from "@workspace/db/queries";
import { fetchText, sleep } from "../lib/declarations.js";

const API = "https://www.contractsfinder.service.gov.uk/Published/Notices/OCDS/Search";

type Party = { id: string; name: string; identifier?: { scheme?: string; id?: string; legalName?: string }; roles?: string[] };
type Release = {
  ocid: string;
  date: string;
  tender?: { title?: string; description?: string; value?: { amount?: number } };
  parties?: Party[];
  buyer?: { id: string; name: string };
  awards?: {
    id: string;
    date?: string;
    datePublished?: string;
    value?: { amount?: number; currency?: string };
    suppliers?: { id: string; name: string }[];
    documents?: { url?: string; documentType?: string }[];
  }[];
};

const ymd = (d: Date) => d.toISOString().slice(0, 10);

async function main() {
  console.log("Contracts Finder awards");
  const source = await getOrCreateSource({
    name: "Contracts Finder (public contract awards)",
    sourceType: "other",
    url: "https://www.contractsfinder.service.gov.uk/",
  });
  const last = await pool.query(`select last_success_at from sources where id = $1`, [source.id]);
  const lastOk: Date | null = last.rows[0]?.last_success_at ?? null;
  const from = process.env.CONTRACTS_FROM
    ? new Date(process.env.CONTRACTS_FROM)
    : lastOk
      ? new Date(lastOk.getTime() - 8 * 86400000)
      : new Date(Date.now() - 730 * 86400000);
  const to = process.env.CONTRACTS_TO ? new Date(process.env.CONTRACTS_TO) : new Date();
  console.log(`Awards published ${ymd(from)} to ${ymd(to)}`);

  const orgs = await pool.query(`select id, companies_house_id from organisations where companies_house_id is not null`);
  const byCh = new Map<string, number>(orgs.rows.map((r) => [String(r.companies_house_id).toUpperCase(), r.id]));
  console.log(`${byCh.size} organisations with a company number to look for`);

  // Repair: an earlier version replaced the supplier with the buyer. Put the supplier back from
  // the company number stored in each notice (a verified match on the number, never the name).
  const fixed = await pool.query(`
    update records r set organisation_id = o.id, updated_at = now()
    from source_records_raw s, organisations o
    where r.record_type = 'contract' and r.raw_source_row_id = s.id
      and upper(o.companies_house_id) = upper(
        (case when jsonb_typeof(s.raw_data::jsonb) = 'string' then (s.raw_data::jsonb #>> '{}')::jsonb else s.raw_data::jsonb end) ->> 'companyNumber')
      and r.organisation_id is distinct from o.id`);
  if (fixed.rowCount) console.log(`${fixed.rowCount} contracts had their supplier put back`);

  const run = await createIngestionRun({});
  await updateIngestionRunStatus(run.id, { status: "running", startedAt: new Date() });
  let created = 0;
  let updated = 0;
  let scanned = 0;
  try {
    // One month at a time keeps each cursor walk short.
    for (let start = new Date(from); start < to; start = new Date(start.getTime() + 30 * 86400000)) {
      const end = new Date(Math.min(start.getTime() + 30 * 86400000, to.getTime()));
      let url: string | undefined = `${API}?publishedFrom=${ymd(start)}&publishedTo=${ymd(end)}&stages=award&limit=100`;
      while (url) {
        // Contracts Finder limits how fast it can be asked; one page a second stays under it.
        await sleep(1000);
        const page = JSON.parse(await fetchText(url, "application/json")) as { releases?: Release[]; links?: { next?: string } };
        const releases = page.releases ?? [];
        scanned += releases.length;
        for (const rel of releases) {
          for (const aw of rel.awards ?? []) {
            for (const s of aw.suppliers ?? []) {
              const party = rel.parties?.find((p) => p.id === s.id);
              if (party?.identifier?.scheme !== "GB-COH" || !party.identifier.id) continue;
              const ch = party.identifier.id.trim().toUpperCase().padStart(8, "0");
              const supplierId = byCh.get(ch);
              if (!supplierId) continue;
              const buyerName = rel.buyer?.name?.trim();
              const buyer = buyerName
                ? await findOrCreateOrganisation({ name: buyerName, orgType: "Public body", nameScope: "contracts:buyer", sourceId: source.id })
                : null;
              const amount = aw.value?.amount ?? rel.tender?.value?.amount;
              const notice = aw.documents?.find((d) => d.documentType === "awardNotice")?.url ?? null;
              const raw = {
                ocid: rel.ocid,
                awardId: aw.id,
                title: rel.tender?.title,
                buyer: buyerName,
                supplier: party.identifier.legalName ?? s.name,
                companyNumber: ch,
                value: aw.value,
                awardDate: aw.date,
                published: aw.datePublished,
                notice,
              };
              const { rawRowIds } = await fetchAndStoreRaw(source.id, [{ rowIndex: 0, rawData: JSON.stringify(raw) }]);
              const rec = await upsertCanonicalRecord({
                title: `Contract: ${rel.tender?.title ?? "Untitled"} (${buyerName ?? "unknown buyer"})`.slice(0, 255),
                summary: `${buyerName ?? "A public body"} awarded a contract to ${s.name} (company ${ch}).${rel.tender?.description ? ` ${rel.tender.description}` : ""}`.slice(0, 4000),
                recordType: "contract",
                reviewStatus: "auto_ingested",
                directness: "direct",
                confidenceBand: "high",
                date: aw.date ? new Date(aw.date) : new Date(rel.date),
                amount: amount != null && (aw.value?.currency ?? "GBP") === "GBP" ? String(amount) : undefined,
                sourceId: source.id,
                rawSourceRowId: rawRowIds[0],
                externalIdType: "contracts_finder_award",
                externalId: `${aw.id}:${ch}`,
                parseVersion: "cf_v1",
                organisationId: supplierId,
                recipientOrganisationId: buyer?.id ?? null,
              });
              // The buyer is kept in recipientOrganisationId. linkEntity sets organisationId, so it is
              // only ever called for the supplier (calling it for the buyer would replace the supplier).
              await linkEntity(rec.id, { type: "organisation", id: supplierId });
              if (rec.isNew) created++;
              else updated++;
            }
          }
        }
        url = page.links?.next;
        await sleep(Number(process.env.CONTRACTS_DELAY_MS ?? 200));
      }
      console.log(`  to ${ymd(end)}: ${scanned} notices read, ${created + updated} matched`);
    }
    await updateIngestionRunStatus(run.id, { status: "completed", completedAt: new Date(), recordsCreated: created, recordsUpdated: updated, recordsErrored: 0 });
    await touchSourceSuccess(source.id);
    console.log(`Done. ${scanned} notices read; new ${created}, updated ${updated}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await updateIngestionRunStatus(run.id, { status: "failed", completedAt: new Date(), errorMessage: msg });
    throw err;
  }
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
