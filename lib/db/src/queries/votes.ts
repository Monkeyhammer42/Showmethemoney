import { db } from "../index";
import { sql } from "drizzle-orm";
import { KIND_SQL } from "./insights";
import { hasArchivedInterests } from "./archived";

/**
 * How MPs who have records linked to an organisation voted in House of Commons divisions,
 * set beside how their own party voted. Facts only: who voted which way, on what date,
 * and how many of their records with the organisation are dated before the vote.
 * Nothing here says that a record and a vote are connected.
 */

const KIND_TEXT: Record<string, string> = {
  work: "paid work",
  money: "donations or support",
  gift: "gifts, visits or hospitality",
  contract: "public contracts",
  contact: "contact as a minister",
  declared: "other interests or records",
};
const KIND_ORDER = Object.keys(KIND_TEXT);

export type VoteLinkedMp = {
  personId: number;
  name: string;
  slug: string;
  memberId: number;
  verified: boolean;
  records: number;
  summary: string[];
  first: string | null;
  last: string | null;
  votedInPeriod: boolean;
};
export type VoteDivisionRow = { divisionId: number; date: string; title: string; ayeCount: number; noCount: number; linkedAye: number; linkedNo: number; linkedDiffer: number };
export type VoteDetail = {
  divisionId: number;
  date: string;
  title: string;
  ayeCount: number;
  noCount: number;
  parties: { party: string; aye: number; no: number }[];
  votes: { personId: number; vote: "Aye" | "No" | null; party: string | null; partyAye: number; partyNo: number; sameAsParty: boolean | null; recordsBefore: number }[];
};

const iso = (d: unknown) => {
  if (!d) return null;
  const x = d instanceof Date ? d : new Date(String(d));
  return Number.isNaN(x.getTime()) ? null : x.toISOString().slice(0, 10);
};

/** Party majority per division: 1 Aye, 2 No, 0 level. */
const PARTY_SIDE = sql`case when sum((vote = 1)::int) > sum((vote = 2)::int) then 1 when sum((vote = 2)::int) > sum((vote = 1)::int) then 2 else 0 end`;

export async function getOrgVotes(slug: string, opts: { division?: number; q?: string; differOnly?: boolean } = {}) {
  const org = (await db.execute(sql`select id, name, slug from organisations where slug = ${slug} limit 1`)).rows[0] as any;
  if (!org) return null;
  let hasTable = true;
  try {
    await db.execute(sql`select 1 from commons_divisions limit 1`);
  } catch {
    hasTable = false;
  }
  const recs = (
    await db.execute(sql`
      select p.id as person_id, p.name, p.slug, p.parliament_member_id, r.date, r.amount, r.directness::text as directness, ${KIND_SQL} as kind
      from records r
      join people p on p.id = r.person_id
      join sources s on s.id = r.source_id
      left join interest_details i on i.record_id = r.id
      where r.is_active and p.parliament_member_id is not null
        and (r.organisation_id = ${org.id} or r.recipient_organisation_id = ${org.id})`)
  ).rows as any[];
  // Older register entries naming the organisation: the organisation is matched by name only.
  if (await hasArchivedInterests())
    recs.push(
      ...((
        await db.execute(sql`
          select p.id as person_id, p.name, p.slug, p.parliament_member_id, a.first_seen as date, null as amount, 'inferred' as directness, a.kind
          from archived_interests a join people p on p.id = a.person_id
          where a.organisation_id = ${org.id} and p.parliament_member_id is not null`)
      ).rows as any[]),
    );
  const byPerson = new Map<number, { mp: VoteLinkedMp; kinds: Map<string, { n: number; total: number }>; dates: string[] }>();
  for (const r of recs) {
    const id = Number(r.person_id);
    if (!byPerson.has(id))
      byPerson.set(id, {
        mp: { personId: id, name: r.name, slug: r.slug, memberId: Number(r.parliament_member_id), verified: false, records: 0, summary: [], first: null, last: null, votedInPeriod: false },
        kinds: new Map(),
        dates: [],
      });
    const x = byPerson.get(id)!;
    x.mp.records++;
    if (r.directness !== "inferred") x.mp.verified = true;
    const k = x.kinds.get(r.kind) ?? { n: 0, total: 0 };
    k.n++;
    k.total += r.amount == null ? 0 : Number(r.amount);
    x.kinds.set(r.kind, k);
    const d = iso(r.date);
    if (d) x.dates.push(d);
  }
  const memberIds = [...byPerson.values()].map((x) => x.mp.memberId);
  const voted = new Set<number>();
  if (hasTable && memberIds.length) {
    const list = sql.join(memberIds.map((m) => sql`${m}`), sql`, `);
    for (const r of (await db.execute(sql`select distinct member_id from commons_votes where member_id in (${list})`)).rows as any[]) voted.add(Number(r.member_id));
  }
  const linked: VoteLinkedMp[] = [...byPerson.values()]
    .map(({ mp, kinds, dates }) => {
      dates.sort();
      mp.first = dates[0] ?? null;
      mp.last = dates[dates.length - 1] ?? null;
      mp.summary = KIND_ORDER.filter((k) => kinds.has(k)).map((k) => {
        const v = kinds.get(k)!;
        return `${KIND_TEXT[k]} (${v.n}${v.total ? `, £${Math.round(v.total).toLocaleString("en-GB")}` : ""})`;
      });
      mp.votedInPeriod = voted.has(mp.memberId);
      return mp;
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const range = hasTable ? ((await db.execute(sql`select min(date) as a, max(date) as b, count(*) as n from commons_divisions`)).rows[0] as any) : null;
  const base = {
    organisation: { id: Number(org.id), name: String(org.name), slug: String(org.slug) },
    linked,
    votesHeld: range && Number(range.n) ? { from: iso(range.a), to: iso(range.b), divisions: Number(range.n) } : null,
  };
  const voters = linked.filter((m) => m.votedInPeriod).map((m) => m.memberId);
  if (!hasTable || !voters.length) return { ...base, divisions: [] as VoteDivisionRow[], division: null as VoteDetail | null };

  const vList = sql.join(voters.map((m) => sql`${m}`), sql`, `);
  const q = (opts.q ?? "").trim();
  const divRows = (
    await db.execute(sql`
      with lv as (
        select v.division_id, v.member_id, v.vote, v.party from commons_votes v where v.member_id in (${vList})
      ),
      ds as (
        select d.* from commons_divisions d
        where d.division_id in (select division_id from lv) and (${q} = '' or d.title ilike ${"%" + q + "%"})
      ),
      ps as (
        select v.division_id, v.party, ${PARTY_SIDE} as side
        from commons_votes v where v.division_id in (select division_id from ds) group by 1, 2
      )
      select ds.division_id, ds.date, ds.title, ds.aye_count, ds.no_count,
        count(*) filter (where lv.vote = 1) as linked_aye,
        count(*) filter (where lv.vote = 2) as linked_no,
        count(*) filter (where ps.side <> 0 and ps.side <> lv.vote) as linked_differ
      from ds
      join lv on lv.division_id = ds.division_id
      left join ps on ps.division_id = lv.division_id and ps.party is not distinct from lv.party
      group by ds.division_id, ds.date, ds.title, ds.aye_count, ds.no_count
      ${opts.differOnly ? sql`having count(*) filter (where ps.side <> 0 and ps.side <> lv.vote) > 0` : sql``}
      order by ds.date desc, ds.division_id desc
      limit 60`)
  ).rows as any[];
  const divisions: VoteDivisionRow[] = divRows.map((r) => ({
    divisionId: Number(r.division_id),
    date: iso(r.date)!,
    title: String(r.title),
    ayeCount: Number(r.aye_count),
    noCount: Number(r.no_count),
    linkedAye: Number(r.linked_aye),
    linkedNo: Number(r.linked_no),
    linkedDiffer: Number(r.linked_differ),
  }));

  let division: VoteDetail | null = null;
  if (opts.division) {
    const d = (await db.execute(sql`select * from commons_divisions where division_id = ${opts.division}`)).rows[0] as any;
    if (d) {
      const parties = (
        await db.execute(sql`
          select coalesce(party, 'Party not given') as party, sum((vote = 1)::int) as aye, sum((vote = 2)::int) as no
          from commons_votes where division_id = ${opts.division} group by 1 order by count(*) desc`)
      ).rows as any[];
      const pmap = new Map(parties.map((p) => [String(p.party), { aye: Number(p.aye), no: Number(p.no) }]));
      const mine = new Map(
        ((await db.execute(sql`select member_id, vote, party from commons_votes where division_id = ${opts.division} and member_id in (${vList})`)).rows as any[]).map((r) => [
          Number(r.member_id),
          r,
        ]),
      );
      const date = iso(d.date)!;
      division = {
        divisionId: Number(d.division_id),
        date,
        title: String(d.title),
        ayeCount: Number(d.aye_count),
        noCount: Number(d.no_count),
        parties: parties.map((p) => ({ party: String(p.party), aye: Number(p.aye), no: Number(p.no) })),
        votes: linked
          .filter((m) => m.votedInPeriod)
          .map((m) => {
            const v = mine.get(m.memberId);
            const party = v ? (v.party ?? "Party not given") : null;
            const ps = party ? pmap.get(party) : undefined;
            const side = ps ? (ps.aye > ps.no ? 1 : ps.no > ps.aye ? 2 : 0) : 0;
            return {
              personId: m.personId,
              vote: v ? (Number(v.vote) === 1 ? "Aye" : "No") : null,
              party,
              partyAye: ps?.aye ?? 0,
              partyNo: ps?.no ?? 0,
              sameAsParty: v && side ? Number(v.vote) === side : null,
              recordsBefore: byPerson.get(m.personId)!.dates.filter((x) => x <= date).length,
            } as VoteDetail["votes"][number];
          }),
      };
    }
  }
  return { ...base, divisions, division };
}
