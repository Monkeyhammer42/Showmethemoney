import { calendarDate } from "@workspace/db/calendarDate";
/**
 * Public contract awards from Contracts Finder (OCDS search API, no key needed).
 *
 * Only awards to a supplier that the site already holds as an organisation with the SAME
 * Companies House number are kept (verified match on the number, never on the name).
 * The buyer (the public body) is stored as an organisation too.
 * Contact names, emails and phone numbers in the notices are not stored.
 *
 * Awards of CONTRACTS_LARGE_AWARD (default £10m) or more are also kept when the supplier is not yet on the
 * site, as long as the notice gives the supplier's Companies House number; the supplier is then added.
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
import { contractValueNote } from "../lib/contract-value.js";

const API = "https://www.contractsfinder.service.gov.uk/Published/Notices/OCDS/Search";

type Party = { id: string; name: string; identifier?: { scheme?: string; id?: string; legalName?: string }; roles?: string[] };
type Release = {
  ocid: string;
  date: string;
  tender?: { title?: string; description?: string; value?: { amount?: number }; procurementMethodDetails?: string };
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


/**
 * Contracts Finder sometimes publishes the same award again later under a new award number (for
 * example with the buyer's name updated). Same notice ID, same supplier company number, same award
 * date, but published at a later time: the later copy is shown and the earlier one is marked
 * "superseded" (kept, not shown). Awards in the same publication (separate lots) are all kept.
 */
async function markRepublishedAwards(): Promise<number> {
  const r = await pool.query(`
    with c as (
      select r.id,
        j ->> 'ocid' as ocid, j ->> 'companyNumber' as ch, left(j ->> 'awardDate', 10) as ad, j ->> 'published' as pub
      from records r
      join source_records_raw s on s.id = r.raw_source_row_id
      cross join lateral (select case when jsonb_typeof(s.raw_data::jsonb) = 'string' then (s.raw_data::jsonb #>> '{}')::jsonb else s.raw_data::jsonb end as j) x
      where r.record_type = 'contract' and r.review_status <> 'disputed'
    ), m as (
      select id, pub, max(pub) over (partition by ocid, ch, ad) as latest
      from c where ocid is not null and ch is not null and pub is not null
    )
    update records set review_status = 'superseded',
      disclosure_note = 'Contracts Finder published this award again later under a new award number; the later copy is shown.',
      updated_at = now()
    where id in (select id from m where pub < latest) and review_status <> 'superseded'`);
  return r.rowCount ?? 0;
}

async function main() {
  console.log("Contracts Finder awards");
  const source = await getOrCreateSource({
    name: "Contracts Finder (public contract awards)",
    sourceType: "other",
    url: "https://www.contractsfinder.service.gov.uk/",
  });
  const last = await pool.query(`select last_success_at from sources where id = $1`, [source.id]);
  const lastOk: Date | null = last.rows[0]?.last_success_at ?? null;
  const oldVersion = await pool.query(`select count(*)::int as n from records where record_type = 'contract' and parse_version in ('cf_v1', 'cf_v2')`);
  const reread = oldVersion.rows[0].n > 0;
  // If the last run stopped for time, carry on from where it got to.
  const saved = await pool.query(`select done_until from import_progress where key = 'contracts_finder'`);
  const resumeFrom: string | null = saved.rows[0]?.done_until ?? null;
  const from = process.env.CONTRACTS_FROM
    ? new Date(process.env.CONTRACTS_FROM)
    : resumeFrom
      ? new Date(resumeFrom + "T00:00:00Z")
    : lastOk && !reread
      ? new Date(lastOk.getTime() - 8 * 86400000)
      : new Date(Date.now() - 730 * 86400000);
  const to = process.env.CONTRACTS_TO ? new Date(process.env.CONTRACTS_TO) : new Date();
  console.log(`Awards published ${ymd(from)} to ${ymd(to)}${resumeFrom && !process.env.CONTRACTS_FROM ? " (carrying on from the last run)" : ""}`);
  // Stop cleanly after this many minutes; the next run carries on from the last month finished.
  const budgetMs = Number(process.env.CONTRACTS_TIME_BUDGET_MIN || 60) * 60000;
  const startedAtMs = Date.now();
  let stoppedAt: Date | null = null;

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

  // Repair: values that are framework ceilings, shared by several suppliers, or token amounts
  // (see contractValueNote). Uses what is already stored; the full re-read below fills the rest.
  const stored = await pool.query(`
    select r.id, r.amount::float8 as amount, r.title, r.summary,
      (select count(*) from records r2 join source_records_raw s2 on s2.id = r2.raw_source_row_id
        where r2.record_type = 'contract' and r2.amount = r.amount
          and (case when jsonb_typeof(s2.raw_data::jsonb) = 'string' then (s2.raw_data::jsonb #>> '{}')::jsonb else s2.raw_data::jsonb end) ->> 'awardId'
            = (case when jsonb_typeof(s.raw_data::jsonb) = 'string' then (s.raw_data::jsonb #>> '{}')::jsonb else s.raw_data::jsonb end) ->> 'awardId') as same_award
    from records r left join source_records_raw s on s.id = r.raw_source_row_id
    where r.record_type = 'contract' and r.amount is not null`);
  let noted = 0;
  for (const row of stored.rows) {
    const note = contractValueNote({ amount: row.amount, text: `${row.title} ${row.summary ?? ""}`, suppliers: Number(row.same_award) });
    if (!note) continue;
    await pool.query(`update records set amount = null, disclosure_note = $2, updated_at = now() where id = $1`, [row.id, note]);
    noted++;
  }
  if (noted) console.log(`${noted} contract values marked as not money paid to the supplier (framework, shared or token)`);

  const supersededBefore = await markRepublishedAwards();
  if (supersededBefore) console.log(`${supersededBefore} contract awards published again later: the earlier copies are kept but not shown`);

  const run = await createIngestionRun({});
  await updateIngestionRunStatus(run.id, { status: "running", startedAt: new Date() });
  let created = 0;
  let updated = 0;
  let scanned = 0;
  let addedSuppliers = 0;
  const LARGE_AWARD = Number(process.env.CONTRACTS_LARGE_AWARD || 10_000_000);
  try {
    // One month at a time keeps each cursor walk short.
    for (let start = new Date(from); start < to; start = new Date(start.getTime() + 30 * 86400000)) {
      if (Date.now() - startedAtMs > budgetMs) {
        stoppedAt = start;
        break;
      }
      const end = new Date(Math.min(start.getTime() + 30 * 86400000, to.getTime()));
      let url: string | undefined = `${API}?publishedFrom=${ymd(start)}&publishedTo=${ymd(end)}&stages=award&limit=100`;
      while (url) {
        // Contracts Finder limits how fast it can be asked; one page a second stays under it.
        await sleep(1000);
        const page = JSON.parse(await fetchText(url, "application/json")) as { releases?: Release[]; links?: { next?: string } };
        const releases = page.releases ?? [];
        scanned += releases.length;
        for (const rel of releases) {
          // Several suppliers can share one notice as separate awards; count them all.
          const allSuppliers = new Set((rel.awards ?? []).flatMap((a) => (a.suppliers ?? []).map((x) => x.id || x.name))).size;
          for (const aw of rel.awards ?? []) {
            for (const s of aw.suppliers ?? []) {
              const party = rel.parties?.find((p) => p.id === s.id);
              if (party?.identifier?.scheme !== "GB-COH" || !party.identifier.id) continue;
              const ch = party.identifier.id.trim().toUpperCase().padStart(8, "0");
              let supplierId = byCh.get(ch);
              if (!supplierId) {
                // Large awards are kept whoever the supplier is, so big contracts are never missed:
                // the supplier is added by its Companies House number (an official identifier, not a name match).
                const big = aw.value?.amount ?? rel.tender?.value?.amount;
                const realValue =
                  big != null &&
                  big >= LARGE_AWARD &&
                  !contractValueNote({
                    amount: big,
                    method: rel.tender?.procurementMethodDetails,
                    text: `${rel.tender?.title ?? ""} ${rel.tender?.description ?? ""}`,
                    suppliers: Math.max(aw.suppliers?.length ?? 1, allSuppliers),
                  });
                if (!realValue) continue;
                const made = await findOrCreateOrganisation({
                  name: (party.identifier.legalName ?? s.name).trim(),
                  orgType: "Company",
                  companiesHouseId: ch,
                  nameScope: "contracts:supplier",
                  sourceId: source.id,
                });
                supplierId = Number(made.id);
                byCh.set(ch, supplierId);
                addedSuppliers++;
              }
              const buyerName = rel.buyer?.name?.trim();
              const buyer = buyerName
                ? await findOrCreateOrganisation({ name: buyerName, orgType: "Public body", nameScope: "contracts:buyer", sourceId: source.id })
                : null;
              const stated = aw.value?.amount ?? rel.tender?.value?.amount;
              const valueNote = contractValueNote({
                amount: stated,
                method: rel.tender?.procurementMethodDetails,
                text: `${rel.tender?.title ?? ""} ${rel.tender?.description ?? ""}`,
                suppliers: Math.max(aw.suppliers?.length ?? 1, allSuppliers),
              });
              const amount = valueNote ? undefined : stated;
              const notice = aw.documents?.find((d) => d.documentType === "awardNotice")?.url ?? null;
              const raw = {
                ocid: rel.ocid,
                awardId: aw.id,
                title: rel.tender?.title,
                buyer: buyerName,
                supplier: party.identifier.legalName ?? s.name,
                companyNumber: ch,
                value: aw.value,
                method: rel.tender?.procurementMethodDetails ?? null,
                suppliers: Math.max(aw.suppliers?.length ?? 1, allSuppliers),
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
                date: calendarDate(aw.date) ?? calendarDate(rel.date),
                amount: amount != null && (aw.value?.currency ?? "GBP") === "GBP" ? String(amount) : undefined,
                sourceId: source.id,
                rawSourceRowId: rawRowIds[0],
                externalIdType: "contracts_finder_award",
                externalId: `${aw.id}:${ch}`,
                parseVersion: "cf_v3",
                organisationId: supplierId,
                recipientOrganisationId: buyer?.id ?? null,
              });
              // The buyer is kept in recipientOrganisationId. linkEntity sets organisationId, so it is
              // only ever called for the supplier (calling it for the buyer would replace the supplier).
              await linkEntity(rec.id, { type: "organisation", id: supplierId });
              await pool.query(`update records set disclosure_note = $2 where id = $1 and disclosure_note is distinct from $2`, [rec.id, valueNote]);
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
    const superseded = await markRepublishedAwards();
    if (superseded) console.log(`${superseded} contract awards published again later: the earlier copies are kept but not shown`);
    if (stoppedAt) {
      // Not finished: keep the place, and do not mark the source as up to date.
      await pool.query(
        `insert into import_progress (key, done_until, updated_at) values ('contracts_finder', $1, now())
         on conflict (key) do update set done_until = excluded.done_until, updated_at = now()`,
        [ymd(stoppedAt)],
      );
      console.log(`Stopped after ${Math.round(budgetMs / 60000)} minutes (time limit). Read up to ${ymd(stoppedAt)}; the next run carries on from there.`);
    } else {
      await pool.query(`delete from import_progress where key = 'contracts_finder'`);
      await touchSourceSuccess(source.id);
    }
    console.log(`Done. ${scanned} notices read; new ${created}, updated ${updated}; ${addedSuppliers} suppliers added for awards of £${LARGE_AWARD.toLocaleString("en-GB")} or more`);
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
