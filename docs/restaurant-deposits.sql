create table halla_restaurant_private.deposits (
 id uuid primary key, name text not null check(length(name) between 1 and 100),
 contract_date date not null, total bigint not null check(total between 1 and 999999999999),
 opening_paid bigint not null check(opening_paid between 0 and total)
);
create table halla_restaurant_private.deposit_requests (
 id uuid primary key, deposit_id uuid not null references halla_restaurant_private.deposits,
 action text not null, payload jsonb not null,
 entry_id uuid unique references halla_restaurant_private.fund_entries
);
alter table halla_restaurant_private.deposits enable row level security;
alter table halla_restaurant_private.deposit_requests enable row level security;
create function halla_restaurant_private.deposit_funds(p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 request_id uuid; dep halla_restaurant_private.deposits%rowtype;
 prior halla_restaurant_private.deposit_requests%rowtype;
 amt bigint; dt date; opening boolean; paid bigint; entry uuid; result jsonb;
begin
 perform halla_restaurant_private.require_member();
 if p_action in ('deposit_create','deposit_pay') then
  perform 1 from halla_ledger_private.state where id for update;
  perform 1 from halla_restaurant_private.state where id for update;
  request_id:=(p_data->>'id')::uuid;
  select * into prior from halla_restaurant_private.deposit_requests where id=request_id;
  if found then
   if prior.payload<>p_data or prior.action<>p_action then raise exception '저장 번호가 중복되었습니다. 내역을 확인해 주세요.'; end if;
  else
   amt:=(p_data->>'amount')::bigint; dt:=(p_data->>'date')::date;
   opening:=coalesce((p_data->>'opening')::boolean,false);
   if amt is null or amt<0 or dt is null or dt>(now() at time zone 'Asia/Seoul')::date then raise exception '날짜와 지급액을 확인해 주세요.'; end if;
   if p_action='deposit_create' then
    insert into halla_restaurant_private.deposits values(request_id,btrim(p_data->>'name'),dt,(p_data->>'total')::bigint,case when opening then amt else 0 end) returning * into dep;
    if amt>dep.total then raise exception '지급액이 보증금 총액을 초과합니다.'; end if;
   else
    select * into strict dep from halla_restaurant_private.deposits where id=(p_data->>'deposit_id')::uuid;
    select dep.opening_paid+coalesce(sum(e.amount),0) into paid from halla_restaurant_private.deposit_requests r join halla_restaurant_private.fund_entries e on e.id=r.entry_id where r.deposit_id=dep.id and e.cancelled_at is null;
    if opening or dt<dep.contract_date or amt=0 or amt>dep.total-paid then raise exception '지급일과 남은 미지급금을 확인해 주세요.'; end if;
   end if;
   if amt>0 and not opening then
    if not exists(select from halla_restaurant_private.fund_accounts where id=(p_data->>'account_id')::uuid and kind in ('bank','cash') and not archived) then raise exception '지급할 통장·현금을 선택해 주세요.'; end if;
    entry:=gen_random_uuid();
    perform halla_restaurant_private.fund_action('post',jsonb_build_object('id',entry,'kind','out','date',dt,'amount',amt,'account_id',p_data->>'account_id','memo','보증금 지급 · '||dep.name));
   end if;
   insert into halla_restaurant_private.deposit_requests values(request_id,dep.id,p_action,p_data,entry);
  end if;
  result:=halla_restaurant_private.fund_snapshot();
 else
  result:=halla_restaurant_private.fund_action(p_action,p_data);
 end if;
 return result||jsonb_build_object('deposits',coalesce((select jsonb_agg(to_jsonb(d)||jsonb_build_object('paid',d.opening_paid+coalesce((select sum(e.amount) from halla_restaurant_private.deposit_requests r join halla_restaurant_private.fund_entries e on e.id=r.entry_id where r.deposit_id=d.id and e.cancelled_at is null),0)) order by d.contract_date desc,d.name) from halla_restaurant_private.deposits d),'[]'::jsonb));
end $$;
revoke all on function halla_restaurant_private.deposit_funds(text,jsonb) from public,anon;
grant execute on function halla_restaurant_private.deposit_funds(text,jsonb) to authenticated;
create or replace function public.halla_restaurant_funds(p_action text default 'read',p_data jsonb default '{}')
returns jsonb language sql set search_path='' as $$select halla_restaurant_private.deposit_funds(p_action,p_data)$$;
