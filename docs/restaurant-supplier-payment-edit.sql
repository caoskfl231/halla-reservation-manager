-- External supplier payment editor: atomically replace an edited debit while retaining the cancelled original and its allocations.
create or replace function halla_restaurant_private.supplier_payment_manage(p_action text,p_data jsonb)
returns jsonb language plpgsql set search_path='' as $edit$
declare
 old_id uuid; new_id uuid; ent halla_restaurant_private.fund_entries%rowtype;
 acc halla_restaurant_private.fund_accounts%rowtype; old_alloc jsonb; expected jsonb;
 sid text; amt bigint; dt date; memo_value text; aid uuid; rows jsonb; alloc jsonb;
 a record; purchase jsonb; capacity numeric; total_alloc numeric:=0;
begin
 perform halla_restaurant_private.require_member();
 perform 1 from halla_ledger_private.state where id for update;
 perform 1 from halla_restaurant_private.state where id for update;
 if p_action='supplier_payment_edit' then
  new_id:=(p_data->>'id')::uuid;old_id:=(p_data->>'original')::uuid;
  if new_id is null or old_id is null or new_id=old_id then raise exception '수정할 거래를 확인해 주세요.';end if;
  if exists(select 1 from halla_restaurant_private.fund_entries where id=new_id) then
   if not exists(select 1 from halla_restaurant_private.fund_entries where id=new_id and cancelled_at is null and request_data->'supplierEdit'=p_data) then raise exception '저장 번호가 중복되었습니다. 수정 결과를 확인해 주세요.';end if;
   return halla_restaurant_private.fund_snapshot();
  end if;
 else old_id:=(p_data->>'id')::uuid;end if;
 select * into ent from halla_restaurant_private.fund_entries where id=old_id for update;
 if not found or ent.cancelled_at is not null or ent.kind<>'purchase' or ent.request_data->>'purchaseMode' is distinct from 'external' or ent.butcher_tx_id is not null or ent.expense_key is not null or ent.receipt_data is not null or ent.ledger_data is not null or nullif(ent.request_data->>'supplier_id','') is null
 or exists(select 1 from halla_restaurant_private.deposit_requests where entry_id=old_id)
 or exists(select 1 from halla_restaurant_private.records where store_name='transactions' and row_data->>'receiptFundEntryId'=old_id::text) then
  raise exception '외부 매입처 지불내역만 수정할 수 있습니다. 새로고침 후 다시 확인해 주세요.';
 end if;
 sid:=ent.request_data->>'supplier_id';
 select coalesce(jsonb_agg(jsonb_build_object('purchase_id',fa.purchase_id,'amount',fa.amount) order by fa.purchase_id),'[]'::jsonb)
 into old_alloc from halla_restaurant_private.fund_allocations fa where fa.entry_id=old_id;
 if (select coalesce(sum((v->>'amount')::bigint),0) from jsonb_array_elements(old_alloc) v)<>ent.amount then raise exception '기존 지불 배분 금액을 확인해 주세요.';end if;
 expected:=jsonb_build_object('date',ent.date,'account_id',ent.account_id,'amount',ent.amount,'memo',ent.memo,'allocations',old_alloc);
 if p_action='supplier_payment_details' then
  with candidates as (
   select r.row_data data,(r.row_data->>'id')::bigint pk,
    coalesce((select sum(fa.amount) from halla_restaurant_private.fund_allocations fa join halla_restaurant_private.fund_entries fe on fe.id=fa.entry_id where fe.cancelled_at is null and fa.purchase_id=(r.row_data->>'id')::bigint and fa.entry_id<>old_id),0)+coalesce((r.row_data->>'payment')::numeric,0)+coalesce((r.row_data->>'paymentDiscount')::numeric,0) other_paid,
    coalesce((select fa.amount from halla_restaurant_private.fund_allocations fa where fa.entry_id=old_id and fa.purchase_id=(r.row_data->>'id')::bigint),0) allocated
   from halla_restaurant_private.records r where r.store_name='transactions' and r.row_data->>'source'='restaurant-manual-purchase' and r.row_data->>'category'='purchase' and r.row_data->>'supplierId'=sid and (r.row_data->>'id')::bigint>0
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',pk,'item',data->>'itemName','date',data->>'date','total',data->'amount','available',greatest(0,(data->>'amount')::numeric-other_paid),'allocated',allocated) order by (allocated>0) desc,data->>'date',pk),'[]'::jsonb)
  into rows from candidates where (data->>'amount')::numeric>other_paid or allocated>0;
  return jsonb_build_object('id',old_id,'supplier_id',sid,'supplier_name',coalesce(ent.request_data->'bankParty'->>'name',(select row_data->>'supplierName' from halla_restaurant_private.records where store_name='transactions' and row_data->>'supplierId'=sid limit 1),sid),'expected',expected,'rows',rows);
 end if;
 if p_data->'expected' is distinct from expected then raise exception '지불내역이 다른 기기에서 변경되었습니다. 새로고침해 주세요.';end if;
 amt:=(p_data->>'amount')::bigint;dt:=(p_data->>'date')::date;aid:=(p_data->>'account_id')::uuid;memo_value:=coalesce(p_data->>'memo','');alloc:=p_data->'allocations';
 if amt is null or amt not between 1 and 999999999999 or dt is null or dt>(now() at time zone 'Asia/Seoul')::date or length(memo_value)>1000 or aid is null or jsonb_typeof(alloc) is distinct from 'array' or jsonb_array_length(alloc) not between 1 and 1000 then raise exception '지불일, 금액, 계좌 및 품목별 지불액을 확인해 주세요.';end if;
 select * into acc from halla_restaurant_private.fund_accounts where id=aid and kind in ('bank','cash') for share;
 if not found or (acc.archived and (aid<>ent.account_id or dt<>ent.date or amt<>ent.amount)) then raise exception '지급 계좌를 확인해 주세요.';end if;
 if (aid<>ent.account_id or dt<>ent.date or amt<>ent.amount) and (exists(select 1 from halla_restaurant_private.fund_entries fe where fe.id<>old_id and fe.cancelled_at is null and fe.account_id=aid and fe.date=dt and fe.amount=amt and fe.kind in ('out','purchase','transfer')) or exists(select 1 from halla_restaurant_private.butcher_receipts() rr where rr.date=dt and rr.amount=amt and rr.account_id=aid)) then raise exception '같은 날짜·금액의 기존 출금이 있습니다. 중복 거래를 확인해 주세요.';end if;
 if (select count(distinct v->>'purchase_id') from jsonb_array_elements(alloc) v)<>jsonb_array_length(alloc) then raise exception '중복 매입품목입니다.';end if;
 for a in select (v->>'purchase_id')::bigint pk,(v->>'amount')::bigint part from jsonb_array_elements(alloc) v loop
  select row_data into purchase from halla_restaurant_private.records where store_name='transactions' and record_key=to_jsonb(a.pk);
  if purchase is null or purchase->>'category' is distinct from 'purchase' or purchase->>'source' is distinct from 'restaurant-manual-purchase' or purchase->>'supplierId' is distinct from sid or (purchase->>'date')::date>dt or a.part is null or a.part<=0 or a.pk<=0 then raise exception '매입처, 매입일 또는 품목별 지불액을 확인해 주세요.';end if;
  select (purchase->>'amount')::numeric-coalesce((purchase->>'payment')::numeric,0)-coalesce((purchase->>'paymentDiscount')::numeric,0)-coalesce(sum(fa.amount),0)
   into capacity from halla_restaurant_private.fund_allocations fa join halla_restaurant_private.fund_entries fe on fe.id=fa.entry_id where fa.purchase_id=a.pk and fe.cancelled_at is null and fa.entry_id<>old_id;
  if a.part>capacity then raise exception '품목의 남은 미지급금을 초과합니다. 새로고침 후 확인해 주세요.';end if;
  total_alloc:=total_alloc+a.part;
 end loop;
 if total_alloc<>amt then raise exception '품목별 지불액 합계가 실제 출금액과 일치해야 합니다.';end if;
 update halla_restaurant_private.fund_entries set cancelled_at=now(),cancelled_by=auth.uid() where id=old_id;
 insert into halla_restaurant_private.fund_entries(id,kind,date,account_id,amount,memo,request_data,created_by)
 values(new_id,'purchase',dt,aid,amt,memo_value,(ent.request_data-'newPurchase'-'supplierEdit')||jsonb_build_object('id',new_id,'date',dt,'account_id',aid,'amount',amt,'memo',memo_value,'supplierEdit',p_data),auth.uid());
 insert into halla_restaurant_private.fund_allocations(entry_id,purchase_id,amount)
 select new_id,(v->>'purchase_id')::bigint,(v->>'amount')::bigint from jsonb_array_elements(alloc) v;
 return halla_restaurant_private.fund_snapshot();
end $edit$;
revoke all on function halla_restaurant_private.supplier_payment_manage(text,jsonb) from public,anon,authenticated;
do $patch$
declare src text:=pg_get_functiondef('halla_restaurant_private.deposit_funds(text,jsonb)'::regprocedure);
begin
 if strpos(src,$old$ if p_action='edit_entry' then$old$)=0 or strpos(src,'supplier_payment_manage')>0 then raise exception 'Unexpected deposit function; review before applying.';end if;
 execute replace(src,$old$ if p_action='edit_entry' then$old$,$new$ if p_action='supplier_payment_details' then
  return halla_restaurant_private.supplier_payment_manage(p_action,p_data);
 elsif p_action='supplier_payment_edit' then
  result:=halla_restaurant_private.supplier_payment_manage(p_action,p_data);
 elsif p_action='edit_entry' then$new$);
end $patch$;
-- Allow purchase metadata and amount corrections without changing existing linked payments.
-- Keep linked supplier, prior payment, receipt identifiers, and deletion protected.
do $patch$
declare src text:=pg_get_functiondef('halla_restaurant_private.guard_fund_links()'::regprocedure);
begin
 if strpos(src,$old$    raise exception '지불된 매입내역입니다. 식당 자금관리에서 지불을 취소한 뒤 원본을 수정해 주세요.';$old$)=0 then raise exception 'Unexpected purchase guard; review before applying.';end if;
 execute replace(src,$old$    raise exception '지불된 매입내역입니다. 식당 자금관리에서 지불을 취소한 뒤 원본을 수정해 주세요.';$old$,$new$
    if TG_TABLE_SCHEMA='halla_restaurant_private' and TG_OP='UPDATE' and d is not null
      and old.row_data->>'source'='restaurant-manual-purchase' and old.row_data->>'category'='purchase'
      and not (old.row_data ? 'receiptFundEntryId')
      and (old.row_data-array['date','itemGroup','itemName','unit','quantity','unitPrice','amount','memo'])=(d-array['date','itemGroup','itemName','unit','quantity','unitPrice','amount','memo'])
      and coalesce(d->>'amount','') ~ '^[1-9][0-9]{0,11}$'
      and coalesce(d->>'unitPrice','') ~ '^[1-9][0-9]{0,11}$'
      and coalesce(d->>'quantity','') ~ '^[0-9]+(\.[0-9]+)?$'
      and (d->>'quantity')::numeric>0
      and round((d->>'quantity')::numeric*(d->>'unitPrice')::numeric)=(d->>'amount')::numeric
      and coalesce(length(btrim(d->>'itemGroup')),0) between 1 and 60
      and coalesce(length(btrim(d->>'itemName')),0) between 1 and 100
      and coalesce(length(btrim(d->>'unit')),0) between 1 and 20
      and coalesce(length(d->>'memo'),0)<=300
      and (d->>'date')::date<=(now() at time zone 'Asia/Seoul')::date
      and not exists(select 1 from halla_restaurant_private.fund_allocations a join halla_restaurant_private.fund_entries fe on fe.id=a.entry_id where fe.cancelled_at is null and to_jsonb(a.purchase_id)=k and (fe.request_data->>'purchaseMode' is distinct from 'external' or fe.date<(d->>'date')::date))
      and (d->>'amount')::numeric>=coalesce((old.row_data->>'payment')::numeric,0)+coalesce((old.row_data->>'paymentDiscount')::numeric,0)+coalesce((select sum(a.amount) from halla_restaurant_private.fund_allocations a join halla_restaurant_private.fund_entries fe on fe.id=a.entry_id where fe.cancelled_at is null and to_jsonb(a.purchase_id)=k),0)
    then return new;end if;
    raise exception '지불 연결을 유지하려면 기존 지불액 이상으로 입력하고 매입처와 지불액을 변경하지 마세요. 지불일과 연결 내역도 확인해 주세요.';$new$);
end $patch$;
