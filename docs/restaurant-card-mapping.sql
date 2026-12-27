-- Durable masked-card routing. No historical fund or transaction rows are changed.
BEGIN;
create table if not exists halla_restaurant_private.card_mappings (
 last4 text primary key check(last4 ~ '^[0-9]{4}$'),
 account_id uuid not null references halla_restaurant_private.fund_accounts(id) on delete cascade,
 kind text not null check(kind in ('card','bank'))
);
alter table halla_restaurant_private.card_mappings enable row level security;
revoke all on halla_restaurant_private.card_mappings from public,anon,authenticated;

create or replace function halla_restaurant_private.card_map(p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m jsonb; suffix text; aid uuid; prev uuid; existing halla_restaurant_private.card_mappings%rowtype; acc halla_restaurant_private.fund_accounts%rowtype;
begin
 perform halla_restaurant_private.require_member();
 perform 1 from halla_ledger_private.state where id for update;
 perform 1 from halla_restaurant_private.state where id for update;
 if jsonb_typeof(p_data->'mappings') is distinct from 'array' or jsonb_array_length(p_data->'mappings') not between 1 and 100
 or (select count(distinct value->>'last4') from jsonb_array_elements(p_data->'mappings'))<>jsonb_array_length(p_data->'mappings') then
 raise exception '카드 연결 정보를 확인해 주세요.';end if;
 for m in select value from jsonb_array_elements(p_data->'mappings') loop
  suffix:=m->>'last4';aid:=(m->>'account_id')::uuid;prev:=nullif(m->>'expected_account','')::uuid;
  if suffix is null or suffix !~ '^[0-9]{4}$' or aid is null then raise exception '카드 끝번호와 장부를 확인해 주세요.';end if;
  select * into existing from halla_restaurant_private.card_mappings where last4=suffix;
  select * into acc from halla_restaurant_private.fund_accounts where id=aid;
  -- A repeated response after a connection was already saved is harmless.
  if existing.account_id=aid and existing.kind=acc.kind and not acc.archived then continue;end if;
  if existing.account_id is distinct from prev then raise exception '다른 기기에서 카드 연결이 변경되었습니다. 다시 인식해 주세요.';end if;
  if m ? 'new_account' then
   if acc.id is not null or m->'new_account'->>'kind' is distinct from 'card' or (m->'new_account'->>'id')::uuid is distinct from aid
    or coalesce((m->'new_account'->>'opening_balance')::bigint,1)>0 or coalesce((m->'new_account'->>'archived')::boolean,false) then raise exception '새 신용카드 장부 정보를 확인해 주세요.';end if;
   perform halla_restaurant_private.fund_action('account',m->'new_account');
   select * into acc from halla_restaurant_private.fund_accounts where id=aid;
  end if;
  if acc.id is null or acc.archived or acc.kind not in ('card','bank') then raise exception '사용 중인 신용카드 또는 체크카드 출금통장을 선택하세요.';end if;
  -- A suffix already used in active approvals may not be silently moved.
  if exists(select 1 from halla_restaurant_private.fund_entries e where e.cancelled_at is null
    and split_part(e.request_data->>'cardApprovalKey',':',1)=suffix
    and (e.account_id<>aid or acc.kind<>'card')) then
   raise exception '끝번호 %의 승인내역이 다른 장부에 등록되어 있습니다. 기존 승인내역을 확인하세요.',suffix;end if;
  insert into halla_restaurant_private.card_mappings(last4,account_id,kind) values(suffix,aid,acc.kind)
   on conflict(last4) do update set account_id=excluded.account_id,kind=excluded.kind;
 end loop;
 return halla_restaurant_private.fund_snapshot();
end $$;
revoke all on function halla_restaurant_private.card_map(jsonb) from public,anon,authenticated;

-- Use the same authenticated, serialized funds RPC. Old clients keep working
-- only if there is no mapping or the selected account agrees with it.
create or replace function halla_restaurant_private.check_card_map(p_data jsonb,strict_mapping boolean)
returns void language plpgsql security definer set search_path='' as $$
declare m halla_restaurant_private.card_mappings%rowtype;
begin
 select * into m from halla_restaurant_private.card_mappings where last4=p_data->'approval'->>'last4';
 if not found then
  if strict_mapping then raise exception '카드 끝번호를 장부에 먼저 연결해 주세요.';end if;
  return;
 end if;
 if m.account_id is distinct from (p_data->>'account_id')::uuid or m.kind<>'card'
 or not exists(select 1 from halla_restaurant_private.fund_accounts a where a.id=m.account_id and a.kind='card' and not a.archived) then
  raise exception '카드 장부 연결이 변경되었거나 체크카드입니다. 장부를 다시 확인해 주세요.';
 end if;
end $$;
revoke all on function halla_restaurant_private.check_card_map(jsonb,boolean) from public,anon,authenticated;

do $patch$
declare src text;
begin
 src:=pg_get_functiondef('halla_restaurant_private.fund_snapshot()'::regprocedure);
 if strpos(src,'card_mappings')=0 then
  if strpos(src,'return result;')=0 then raise exception 'Unexpected fund_snapshot version';end if;
  execute replace(src,'return result;', $new$return result||jsonb_build_object('card_mappings',coalesce((select jsonb_agg(to_jsonb(m) order by last4) from halla_restaurant_private.card_mappings m),'[]'::jsonb));$new$);
 end if;
 src:=pg_get_functiondef('halla_restaurant_private.fund_action(text,jsonb)'::regprocedure);
 if strpos(src,'check_card_map(p_data')=0 then
  if strpos(src,$old$ if p_action='card_approval' then return halla_restaurant_private.card_approval(p_data); end if;$old$)=0 then raise exception 'Unexpected fund_action version';end if;
  execute replace(src,$old$ if p_action='card_approval' then return halla_restaurant_private.card_approval(p_data); end if;$old$,
   $new$ if p_action='card_map' then return halla_restaurant_private.card_map(p_data); end if;
 if p_action in ('card_approval','card_approval_mapped') then
  perform halla_restaurant_private.check_card_map(p_data,p_action='card_approval_mapped');
  return halla_restaurant_private.card_approval(p_data);
 end if;$new$);
 end if;
end $patch$;
COMMIT;
