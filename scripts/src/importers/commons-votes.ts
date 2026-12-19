/**
 * House of Commons votes (divisions) from the official Commons Votes API
 * (commonsvotes-api.parliament.uk). Reads every division on or after VOTES_FROM
 * (default 2024-07-04, the start of the current Parliament) and stores how each MP voted,
 * as recorded. A division already stored is read again only if Parliament has updated it.
 */
import { pool } from "../pipeline.js";
import { fetchText, sleep } from "../lib/declarations.js";

type Member = { MemberId: number; Party?: string | null };
type Division = {
  DivisionId: number;
  Date: string;
  Number?: number;
  Title: string;
  AyeCount: number;
  NoCount: number;
  PublicationUpdated?: string;
  Ayes?: Member[];
  Noes?: Member[];
  AyeTellers?: Member[];
  NoTellers?: Member[];
};
const API = "https://commonsvotes-api.parliament.uk/data";

async function main() {
  const from = (process.env.VOTES_FROM || "2024-07-04").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) throw new Error(`VOTES_FROM must look like 2024-07-04 (got ${from})`);
  console.log(`Commons votes on or after ${from}`);
  const have = new Map(
    ((await pool.query(`select division_id, publication_updated from commons_divisions`)).rows as any[]).map((r) => [Number(r.division_id), r.publication_updated as string | null]),
  );

  const list: Division[] = [];
  for (let skip = 0; ; skip += 25) {
    const page = JSON.parse(
      await fetchText(`${API}/divisions.json/search?queryParameters.startDate=${from}&queryParameters.skip=${skip}&queryParameters.take=25`, "application/json"),
    ) as Division[];
    list.push(...page);
    if (page.length < 25) break;
    await sleep(150);
  }
  const todo = list.filter((d) => have.get(d.DivisionId) !== (d.PublicationUpdated ?? null));
  console.log(`${list.length} divisions listed; ${todo.length} new or updated to read`);

  let done = 0;
  let votes = 0;
  for (const s of todo) {
    const d = JSON.parse(await fetchText(`${API}/division/${s.DivisionId}.json`, "application/json")) as Division;
    const rows = new Map<number, { vote: number; party: string | null }>();
    for (const m of [...(d.Ayes ?? []), ...(d.AyeTellers ?? [])]) rows.set(m.MemberId, { vote: 1, party: m.Party ?? null });
    for (const m of [...(d.Noes ?? []), ...(d.NoTellers ?? [])]) rows.set(m.MemberId, { vote: 2, party: m.Party ?? null });
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query(
        `insert into commons_divisions (division_id, date, number, title, aye_count, no_count, publication_updated)
         values ($1, $2, $3, $4, $5, $6, $7)
         on conflict (division_id) do update set date = excluded.date, number = excluded.number, title = excluded.title,
           aye_count = excluded.aye_count, no_count = excluded.no_count, publication_updated = excluded.publication_updated, fetched_at = now()`,
        [d.DivisionId, d.Date.slice(0, 10), d.Number ?? null, d.Title, d.AyeCount, d.NoCount, d.PublicationUpdated ?? null],
      );
      await client.query(`delete from commons_votes where division_id = $1`, [d.DivisionId]);
      const ids = [...rows.keys()];
      await client.query(
        `insert into commons_votes (division_id, member_id, vote, party)
         select $1, * from unnest($2::int[], $3::smallint[], $4::text[])`,
        [d.DivisionId, ids, ids.map((i) => rows.get(i)!.vote), ids.map((i) => rows.get(i)!.party)],
      );
      await client.query("commit");
    } catch (e) {
      await client.query("rollback");
      throw e;
    } finally {
      client.release();
    }
    votes += rows.size;
    if (++done % 50 === 0) console.log(`  ${done}/${todo.length} divisions read`);
    await sleep(120);
  }
  console.log(`Done: ${done} divisions read, ${votes} votes saved`);
  await pool.end();
}

main().catch((e) => {
  console.error("Commons votes import failed:", e);
  process.exit(1);
});
