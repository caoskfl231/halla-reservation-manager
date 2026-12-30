-- A separate, shared display baseline. Does not create any fund entries or alter ledger balances.
create table halla_restaurant_private.capital_baseline (
  id boolean primary key default true check (id),
  total bigint not null check (total between 0 and 999999999999),
  initial_deposit bigint not null check (initial_deposit between 0 and total),
  revision bigint not null check (revision > 0),
  updated_at timestamptz not null default now(),
  updated_by uuid not null
);
alter table halla_restaurant_private.capital_baseline enable row level security;
revoke all on halla_restaurant_private.capital_baseline from public, anon, authenticated;
create function halla_restaurant_private.capital_dashboard(p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
  member_role text:=halla_restaurant_private.require_member();
  capital halla_restaurant_private.capital_baseline%rowtype;
  total_value bigint;
  deposit_value bigint;
  expected bigint;
  changed integer;
begin
  if p_action='set' then
    if member_role<>'owner' then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
    if coalesce(p_data->>'total','') !~ '^[0-9]{1,12}$'
       or coalesce(p_data->>'initial_deposit','') !~ '^[0-9]{1,12}$'
       or coalesce(p_data->>'revision','') !~ '^[0-9]{1,15}$' then
      raise exception '투자금, 초기 보증금 및 변경 버전을 확인해 주세요.';
    end if;
    total_value:=(p_data->>'total')::bigint;
    deposit_value:=(p_data->>'initial_deposit')::bigint;
    expected:=(p_data->>'revision')::bigint;
    if deposit_value>total_value then raise exception '초기 보증금은 투자금을 초과할 수 없습니다.'; end if;
    if expected=0 then
      insert into halla_restaurant_private.capital_baseline(id,total,initial_deposit,revision,updated_by)
      values(true,total_value,deposit_value,1,auth.uid()) on conflict(id) do nothing;
    else
      update halla_restaurant_private.capital_baseline
      set total=total_value,initial_deposit=deposit_value,revision=revision+1,
          updated_at=now(),updated_by=auth.uid()
      where id and revision=expected;
    end if;
    get diagnostics changed=row_count;
    if changed<>1 then raise exception 'LEDGER_CONFLICT' using errcode='40001'; end if;
  elsif p_action is distinct from 'read' then
    raise exception '지원하지 않는 투자금 관리 요청입니다.';
  end if;
  select * into capital from halla_restaurant_private.capital_baseline where id;
  return jsonb_build_object('total',capital.total,'initial_deposit',capital.initial_deposit,
    'revision',coalesce(capital.revision,0),'can_edit',member_role='owner');
end $fn$;
revoke all on function halla_restaurant_private.capital_dashboard(text,jsonb) from public,anon,authenticated;
grant execute on function halla_restaurant_private.capital_dashboard(text,jsonb) to authenticated;
create function public.halla_restaurant_capital(p_action text default 'read',p_data jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path='' as $fn$
select halla_restaurant_private.capital_dashboard(p_action,p_data)
$fn$;
revoke all on function public.halla_restaurant_capital(text,jsonb) from public,anon,authenticated;
grant execute on function public.halla_restaurant_capital(text,jsonb) to authenticated;
