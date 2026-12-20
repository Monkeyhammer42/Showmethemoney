/**
 * Tables the website reads that the weekly import's database update may not have made yet.
 * The website is deployed before that update runs, so it makes them itself (same shape as the
 * schema files, so the later update finds nothing to change). Safe to run every start.
 */
import { pool } from "./index";

export async function ensureNewTables() {
  await pool.query(`
    create table if not exists person_combines (
      id serial primary key,
      merged_id integer not null,
      kept_id integer not null,
      strength text not null,
      reasons jsonb not null,
      moved jsonb not null,
      created_at timestamp default now() not null,
      undone_at timestamp,
      undone_by text
    );
    create index if not exists person_combines_merged_idx on person_combines (merged_id);
    create index if not exists person_combines_kept_idx on person_combines (kept_id);
    create table if not exists duplicate_checks (
      id serial primary key,
      entity_type text not null,
      entity_id_low integer not null,
      entity_id_high integer not null,
      name_low text not null,
      name_high text not null,
      decision text not null,
      strength text,
      reasons jsonb not null,
      checked_at timestamp default now() not null
    );
    create unique index if not exists duplicate_checks_pair_uq on duplicate_checks (entity_type, entity_id_low, entity_id_high);
    create index if not exists duplicate_checks_decision_idx on duplicate_checks (decision);
    alter table if exists organisation_combines add column if not exists reasons jsonb;
  `);
}
