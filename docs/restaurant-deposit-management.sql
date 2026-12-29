-- Preserve original payment entries; archive only zero-paid contracts.
-- Patch the live definition without replacing unrelated fund actions.
do $patch$
declare src text:=pg_get_functiondef('halla_restaurant_private.deposit_funds(text,jsonb)'::regprocedure);
begin
 if strpos(src,$old$ elsif p_action in ('deposit_create','deposit_pay') then$old$)=0 or strpos(src,$old$    select * into strict dep from halla_restaurant_private.deposits where id=(p_data->>'deposit_id')::uuid;$old$)=0 or strpos(src,$old$from halla_restaurant_private.deposits d),'[]'::jsonb)$old$)=0 then
  raise exception 'Unexpected deposit_funds definition; review migration before applying.';
 end if;
 if strpos(src, 'deposit_edit')>0 then raise exception 'Deposit management is already installed.'; end if;
 src:=replace(src,$old$ elsif p_action in ('deposit_create','deposit_pay') then$old$,$new$ elsif p_action in ('deposit_edit','deposit_delete') then
  perform 1 from halla_ledger_private.state where id for update;
  perform 1 from halla_restaurant_private.state where id for update;
  request_id:=(p_data->>'id')::uuid;
  if request_id is null or p_data->>'deposit_id' is null then raise exception '보증금 등록번호를 확인해 주세요.'; end if;
  select * into prior from halla_restaurant_private.deposit_requests where id=request_id;
  if found then
   if prior.payload is distinct from p_data or prior.action is distinct from p_action then raise exception '저장 번호가 중복되었습니다. 내역을 확인해 주세요.'; end if;
  else
   select * into dep from halla_restaurant_private.deposits where id=(p_data->>'deposit_id')::uuid for update;
   if not found or exists(select 1 from halla_restaurant_private.deposit_requests where deposit_id=dep.id and action='deposit_delete') then
    raise exception '삭제되었거나 존재하지 않는 보증금입니다. 새로고침해 주세요.';
   end if;
   select dep.opening_paid+coalesce(sum(e.amount),0) into paid from halla_restaurant_private.deposit_requests r join halla_restaurant_private.fund_entries e on e.id=r.entry_id where r.deposit_id=dep.id and e.cancelled_at is null;
   if p_data->'expected' is distinct from jsonb_build_object('name',dep.name,'contract_date',dep.contract_date,'total',dep.total,'paid',paid) then
    raise exception '보증금 내역이 변경되었습니다. 새로고침 후 다시 확인해 주세요.';
   end if;
   if p_action='deposit_delete' then
    if paid<>0 or dep.opening_paid<>0 or exists(select 1 from halla_restaurant_private.deposit_requests r join halla_restaurant_private.fund_entries e on e.id=r.entry_id where r.deposit_id=dep.id and e.cancelled_at is null) then
     raise exception '지급액이 있는 보증금은 삭제할 수 없습니다.';
    end if;
   else
    amt:=(p_data->>'total')::bigint; dt:=(p_data->>'date')::date;
    if coalesce(length(btrim(p_data->>'name')),0) not between 1 and 100 or amt is null or amt not between 1 and 999999999999 or amt<paid or dt is null or dt>(now() at time zone 'Asia/Seoul')::date then
     raise exception '보증금명, 계약일 및 총액을 확인해 주세요. 총액은 기존 지급액보다 작을 수 없습니다.';
    end if;
    if exists(select 1 from halla_restaurant_private.deposit_requests r join halla_restaurant_private.fund_entries e on e.id=r.entry_id where r.deposit_id=dep.id and e.cancelled_at is null and e.date<dt) then
     raise exception '계약일은 기존 지급일 이후로 변경할 수 없습니다.';
    end if;
    update halla_restaurant_private.deposits set name=btrim(p_data->>'name'),contract_date=dt,total=amt where id=dep.id;
   end if;
   insert into halla_restaurant_private.deposit_requests(id,deposit_id,action,payload,entry_id) values(request_id,dep.id,p_action,p_data,null);
  end if;
  result:=halla_restaurant_private.fund_snapshot();
 elsif p_action in ('deposit_create','deposit_pay') then$new$);
 src:=replace(src,$old$    select * into strict dep from halla_restaurant_private.deposits where id=(p_data->>'deposit_id')::uuid;$old$,$new$    select * into strict dep from halla_restaurant_private.deposits where id=(p_data->>'deposit_id')::uuid;
    if exists(select 1 from halla_restaurant_private.deposit_requests where deposit_id=dep.id and action='deposit_delete') then
     raise exception '삭제된 보증금에는 지급할 수 없습니다.';
    end if;$new$);
 src:=replace(src,$old$from halla_restaurant_private.deposits d),'[]'::jsonb)$old$,$new$from halla_restaurant_private.deposits d where not exists(select 1 from halla_restaurant_private.deposit_requests r where r.deposit_id=d.id and r.action='deposit_delete')),'[]'::jsonb)$new$);
 execute src;
end $patch$;

