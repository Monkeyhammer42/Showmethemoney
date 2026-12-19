/**
 * MPs' second jobs: payments declared under "Employment and earnings" in the Register of
 * Members' Financial Interests. Jobs (category 1) are read first; then the payment entries
 * (categories 1.1 ad hoc and 1.2 ongoing) are read on their own, because the jobs list
 * nests only some of them. Each payment is joined to its job by parentInterestId.
 * Every payment is stored as declared (amount, hours, dates); nothing is estimated.
 */
import { pool } from "../pipeline.js";
import { fetchText, sleep } from "../lib/declarations.js";

type Field = { name: string; value: unknown };
type Interest = {
  id: number;
  summary?: string;
  registrationDate?: string;
  category?: { name?: string };
  member?: { id: number; nameDisplayAs?: string };
  fields?: Field[];
  childInterests?: Interest[];
};

const f = (it: Interest, name: string) => {
  const v = it.fields?.find((x) => x.name === name)?.value;
  return v == null || v === "" ? null : v;
};
const str = (v: unknown) => (v == null ? null : String(v));
const dateOrNull = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const num = (v: unknown) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : String(v));

async function main() {
  console.log("MPs' second jobs: payments declared in the Register of Members' Financial Interests");
  const people = await pool.query<{ id: number; parliament_member_id: number }>(`select id, parliament_member_id from people where parliament_member_id is not null`);
  const personBy = new Map(people.rows.map((r) => [Number(r.parliament_member_id), Number(r.id)]));

  const readAll = async (categoryId: number) => {
    const out: Interest[] = [];
    for (let skip = 0; ; skip += 20) {
      const j = JSON.parse(
        await fetchText(`https://interests-api.parliament.uk/api/v1/Interests?CategoryId=${categoryId}&Take=20&Skip=${skip}`, "application/json"),
      ) as { items?: (Interest & { parentInterestId?: number | null })[]; totalResults?: number };
      out.push(...(j.items ?? []));
      if (!j.items?.length || out.length >= (j.totalResults ?? 0)) break;
      await sleep(200);
    }
    return out as (Interest & { parentInterestId?: number | null })[];
  };
  const jobs = await readAll(12);
  const jobBy = new Map(jobs.map((j) => [j.id, j]));
  const payments = [...(await readAll(1)), ...(await readAll(2))];
  console.log(`${jobs.length} job entries, ${payments.length} payment entries`);

  let n = 0;
  let orphan = 0;
  for (const p of payments) {
    const job = p.parentInterestId ? jobBy.get(p.parentInterestId) : undefined;
    const member = p.member ?? job?.member;
    const memberId = member?.id;
    if (!memberId || !p.parentInterestId) {
      orphan++;
      continue;
    }
    {
      const ongoing = /ongoing/i.test(p.category?.name ?? "");
      await pool.query(
        `insert into second_job_payments (interest_id, parent_interest_id, person_id, parliament_member_id, member_name, payer_name, payer_business, job_title,
           payment_kind, received_date, start_date, end_date, regularity, value, hours, hours_period, hours_details, payment_type, payment_description, donated, registration_date)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
         on conflict (interest_id) do update set person_id = excluded.person_id, payer_name = excluded.payer_name, payer_business = excluded.payer_business,
           job_title = excluded.job_title, received_date = excluded.received_date, start_date = excluded.start_date, end_date = excluded.end_date,
           regularity = excluded.regularity, value = excluded.value, hours = excluded.hours, hours_period = excluded.hours_period, hours_details = excluded.hours_details,
           payment_type = excluded.payment_type, payment_description = excluded.payment_description, donated = excluded.donated, fetched_at = now()`,
        [
          p.id,
          p.parentInterestId,
          personBy.get(memberId) ?? null,
          memberId,
          member?.nameDisplayAs ?? "",
          job ? str(f(job, "PayerName")) : null,
          job ? str(f(job, "PayerNatureOfBusiness")) : null,
          str(f(p, "JobTitle")) ?? (job ? str(f(job, "JobTitle")) : null),
          ongoing ? "Ongoing" : "Ad hoc",
          dateOrNull(f(p, "ReceivedDate")),
          dateOrNull(f(p, "StartDate")),
          dateOrNull(f(p, "EndDate")),
          str(f(p, "RegularityOfPayment")),
          num(f(p, "Value")),
          num(f(p, "HoursWorked")),
          str(f(p, "PeriodForHoursWorked")),
          str(f(p, "HoursDetails")),
          str(f(p, "PaymentType")),
          str(f(p, "PaymentDescription")),
          f(p, "IsPaymentDonated") == null ? null : f(p, "IsPaymentDonated") === true || f(p, "IsPaymentDonated") === "true",
          dateOrNull(p.registrationDate),
        ],
      );
      n++;
    }
  }
  if (orphan) console.log(`${orphan} payments had no job entry and were skipped`);
  // Payments no longer in the register (removed or corrected) are taken out.
  const ids = payments.map((p) => p.id);
  if (ids.length) await pool.query(`delete from second_job_payments where not (interest_id = any($1::int[]))`, [ids]);
  console.log(`Done: ${n} payments stored`);
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
