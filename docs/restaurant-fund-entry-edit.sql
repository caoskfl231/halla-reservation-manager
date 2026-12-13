do $patch$
declare src text;
begin
 src:=pg_get_functiondef('halla_restaurant_private.deposit_funds(text,jsonb)'::regprocedure);
 if strpos(src,$old$ if p_action in ('deposit_create','deposit_pay') then$old$)=0 or strpos(src,'edit_entry')>0 then raise exception 'Unexpected version';end if;
 execute replace(src,$old$ if p_action in ('deposit_create','deposit_pay') then$old$,$new$ if p_action='edit_entry' then
  perform 1 from halla_ledger_private.state where id for update;
  perform 1 from halla_restaurant_private.state where id for update;
  request_id:=(p_data->>'id')::uuid;
  entry:=(p_data->>'original')::uuid;
  if entry is null or request_id is null or entry=request_id or coalesce(p_data->>'kind','') not in ('in','out','transfer') then
   raise exception '수정할 거래를 확인해 주세요.';
  end if;
  if exists(select 1 from halla_restaurant_private.fund_entries where id=request_id) then
   if not exists(select 1 from halla_restaurant_private.fund_entries where id=request_id and request_data=p_data and cancelled_at is null) then
    raise exception '저장 결과를 새로고침 후 확인해 주세요.';
   end if;
  else
   if not exists(select 1 from halla_restaurant_private.fund_entries where id=entry and cancelled_at is null and expense_key is null and kind in ('in','out','transfer')) then
    raise exception '이미 변경되었거나 원본에서 수정해야 하는 거래입니다. 내역을 다시 확인해 주세요.';
   end if;
   select * into prior from halla_restaurant_private.deposit_requests where entry_id=entry;
   if found then
    select * into strict dep from halla_restaurant_private.deposits where id=prior.deposit_id;
    select dep.opening_paid+coalesce(sum(e.amount),0) into paid from halla_restaurant_private.deposit_requests r join halla_restaurant_private.fund_entries e on e.id=r.entry_id where r.deposit_id=dep.id and e.cancelled_at is null and e.id<>entry;
    if p_data->>'kind'<>'out' or (p_data->>'date')::date<dep.contract_date or (p_data->>'amount')::bigint>dep.total-paid or not exists(select from halla_restaurant_private.fund_accounts where id=(p_data->>'account_id')::uuid and kind in ('bank','cash')) then
     raise exception '보증금 계약일, 지급 계좌와 남은 지급액을 확인해 주세요.';
    end if;
   end if;
   perform halla_restaurant_private.fund_action('cancel',jsonb_build_object('id',entry));
   perform halla_restaurant_private.fund_action('post',p_data);
   update halla_restaurant_private.deposit_requests set entry_id=request_id where entry_id=entry;
  end if;
  result:=halla_restaurant_private.fund_snapshot();
 elsif p_action in ('deposit_create','deposit_pay') then$new$);
 src:=pg_get_functiondef('halla_restaurant_private.fund_snapshot()'::regprocedure);
 if strpos(src,$old$'memo',e.memo,'cancelled_at'$old$)=0 then raise exception 'Unexpected snapshot';end if;
 execute replace(src,$old$'memo',e.memo,'cancelled_at'$old$,$new$'memo',e.memo,'restaurantPayee',e.request_data->>'restaurantPayee','depositPayment',exists(select 1 from halla_restaurant_private.deposit_requests dr where dr.entry_id=e.id),'cancelled_at'$new$);
end $patch$;