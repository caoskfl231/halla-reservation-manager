-- Run with the card approval function body transformed to pg_temp (see
-- test runner). No restaurant/ledger tables or production sequences are used.
create temp table ledger_state(id boolean primary key);
insert into pg_temp.ledger_state values(true);
create temp table state(id boolean primary key,revision bigint default 0,updated_at timestamptz,updated_by uuid);
insert into pg_temp.state(id) values(true);
create temp sequence record_version_seq;
create temp sequence transaction_id_seq start 100;
create temp table records(store_name text,record_key jsonb,row_data jsonb,version bigint default nextval('pg_temp.record_version_seq'),primary key(store_name,record_key));
create temp table fund_accounts(id uuid primary key,kind text,archived boolean default false,opening_date date,opening_balance bigint);
create temp table fund_entries(id uuid primary key,kind text,date date,account_id uuid,to_account_id uuid,amount bigint,memo text,request_data jsonb,receipt_data jsonb,created_by uuid,cancelled_at timestamptz);
create temp table fund_allocations(entry_id uuid,purchase_id bigint,amount bigint);
create function pg_temp.require_member() returns text language sql as $$select 'test'::text$$;
create function pg_temp.reserve_transaction_id() returns bigint language sql as $$select nextval('pg_temp.transaction_id_seq')$$;
create function pg_temp.fund_snapshot() returns jsonb language sql as $$select jsonb_build_object('entries',(select coalesce(jsonb_agg(to_jsonb(e)),'[]') from pg_temp.fund_entries e where e.cancelled_at is null))$$;
