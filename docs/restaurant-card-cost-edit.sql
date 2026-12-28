-- Reclassify a single cost created by a card approval; never repost the approval.
BEGIN;
create or replace function halla_restaurant_private.guard_card_approval_record()
returns trigger language plpgsql security definer set search_path='' as $$
declare ent halla_restaurant_private.fund_entries%rowtype;
begin
 if old.store_name='transactions' and old.row_data ? 'receiptFundEntryId' then
  select * into ent from halla_restaurant_private.fund_entries
   where id=(old.row_data->>'receiptFundEntryId')::uuid and cancelled_at is null;
  if found then
   -- Only the exact, server-prepared replacement may pass, within the same
   -- transaction. No client can write this private fund entry authorization.
   if tg_op='UPDATE' and new.store_name=old.store_name and new.record_key=old.record_key
    and ent.request_data ? 'cardApprovalKey'
    and ent.receipt_data->'classification_edit'->'before'=old.row_data
    and ent.receipt_data->'classification_edit'->'after'=new.row_data
    and new.row_data->'id'=old.row_data->'id'
    and new.row_data->'date'=old.row_data->'date'
    and new.row_data->'amount'=old.row_data->'amount'
    and new.row_data->'cardApprovalKey'=old.row_data->'cardApprovalKey'
    and new.row_data->'receiptFundEntryId'=old.row_data->'receiptFundEntryId'
   then return new;end if;
   raise exception '자금관리에서 카드 승인 비용을 수정해 주세요.';
  end if;
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;

create or replace function halla_restaurant_private.card_cost_edit(p_data jsonb, saving boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 ent halla_restaurant_private.fund_entries%rowtype;
 rec halla_restaurant_private.records%rowtype;
 original jsonb; before_data jsonb; revised jsonb; paid_data jsonb; ap jsonb;
 merchant text; mode text; group_name text; item_name text; supplier_id text;
 supplier jsonb; matches bigint; approval_key text;
begin
 perform halla_restaurant_private.require_member();
 perform 1 from halla_ledger_private.state where id for update;
 perform 1 from halla_restaurant_private.state where id for update;
 select * into ent from halla_restaurant_private.fund_entries where id=(p_data->>'id')::uuid and cancelled_at is null;
 if not found or ent.kind<>'out' or not (ent.request_data ? 'cardApprovalKey') then
  raise exception '활성 카드 승인내역이 아닙니다.';
 end if;
 original:=ent.receipt_data->'original'->0;
 if (jsonb_array_length(ent.receipt_data->'original')=1 and original->>'new'='true'
     and ent.request_data->'payload'->>'mode' in ('purchase','expense')) is not true then
  raise exception '기존 증빙과 연결된 카드 거래는 원본 품목과 결제 연결을 보호하기 위해 이 화면에서 변경할 수 없습니다.';
 end if;
 select * into rec from halla_restaurant_private.records where store_name='transactions' and record_key=original->'id';
 before_data:=original->'before';
 ap:=ent.request_data->'payload'->'approval';
 merchant:=ap->>'name';approval_key:=ent.request_data->>'cardApprovalKey';
 if not found or (rec.row_data->>'receiptFundEntryId'=ent.id::text and rec.row_data->>'cardApprovalKey'=approval_key
  and rec.row_data->>'date'=ent.date::text and (rec.row_data->>'amount')::bigint=ent.amount
  and rec.row_data->>'category' in ('purchase','expense')
  and rec.row_data=(before_data||jsonb_build_object(
   case when before_data->>'category'='purchase' then 'payment' else 'priorPaid' end,ent.amount,
   'paymentMethod','카드','receiptPaidMethod','card','receiptCardKind','credit','receiptFundEntryId',ent.id::text,'cardApprovalKey',approval_key))) is not true then
  raise exception '카드 승인과 연결된 비용이 변경되었습니다. 원본 확인이 필요합니다.';
 end if;
 if not saving then
  return jsonb_build_object('id',ent.id,'date',ent.date,'amount',ent.amount,'merchant',merchant,
   'mode',rec.row_data->>'category','group',coalesce(rec.row_data->>'itemGroup',rec.row_data->>'expenseGroup'),
   'item',rec.row_data->>'itemName','supplier_id',rec.row_data->>'supplierId','version',rec.version::text);
 end if;
 if p_data->>'version' is distinct from rec.version::text then
  raise exception '다른 기기에서 변경된 거래입니다. 닫은 뒤 다시 열어 주세요.';
 end if;
 mode:=p_data->>'mode';group_name:=btrim(coalesce(p_data->>'group',''));item_name:=btrim(coalesce(p_data->>'item',''));
 if mode is null or mode not in ('purchase','expense') or length(group_name) not between 1 and 60 or length(item_name)>120 then
  raise exception '매입·지출 구분 및 항목을 확인해 주세요.';
 end if;
 if mode='purchase' then
  supplier_id:=p_data->>'supplier_id';
  if supplier_id='new' then
   if halla_restaurant_private.card_party_key(merchant)~'^할라(정육|축산)' then raise exception '할라축산은 정육점에서 먼저 등록해 주세요.';end if;
   select count(*),min(row_data->>'id') into matches,supplier_id
    from halla_restaurant_private.records where store_name='customers' and coalesce(row_data->>'archived','false')<>'true'
    and coalesce(row_data->>'status','')<>'inactive' and (row_data->>'source'='restaurant-purchase-supplier' or row_data->>'type' like '%매입%')
    and halla_restaurant_private.card_party_key(row_data->>'name')=halla_restaurant_private.card_party_key(merchant);
   if matches>1 then raise exception '동일 이름의 매입처가 여러 곳 있습니다. 직접 선택하세요.';end if;
   if matches=0 then
    supplier_id:='restaurant-supplier:card:'||ent.id::text;
    insert into halla_restaurant_private.records(store_name,record_key,row_data) values('customers',to_jsonb(supplier_id),
    jsonb_build_object('id',supplier_id,'name',merchant,'type','매입처','group','기타','status','active','source','restaurant-purchase-supplier','openingBalance',0));
   end if;
  end if;
  select row_data into supplier from halla_restaurant_private.records where store_name='customers' and row_data->>'id'=supplier_id and coalesce(row_data->>'archived','false')<>'true' and coalesce(row_data->>'status','')<>'inactive' and (row_data->>'source'='restaurant-purchase-supplier' or row_data->>'type' like '%매입%');
  if supplier is null or supplier_id='halla-butcher' or halla_restaurant_private.card_party_key(supplier->>'name')~'^할라(정육|축산)' then raise exception '등록된 외부 매입처를 선택해 주세요.';end if;
 end if;
 -- Retain the same transaction ID, document, amounts, date, quantity, and approval.
 -- Update the unpaid restoration record too, so a later cancellation preserves the corrected category.
 revised:=(before_data-'supplierId'-'itemGroup'-'payment'-'paymentDiscount'-'expenseGroup'-'expenseItemName'-'expenseItemCode'-'priorPaid'-'expensePayments')
   ||jsonb_build_object('category',mode,'itemName',coalesce(nullif(item_name,''),'카드 승인 합계 (품목 미확인)'),
    'supplierName',case when mode='purchase' then supplier->>'name' else merchant end,'paymentMethod','미결제');
 if mode='purchase' then
  revised:=revised||jsonb_build_object('source','restaurant-manual-purchase','supplierId',supplier->'id','itemGroup',group_name,'payment',0,'paymentDiscount',0);
 else
  revised:=revised||jsonb_build_object('source','restaurant-expenses','expenseGroup',group_name,'expenseItemName',revised->>'itemName','expenseItemCode','','priorPaid',0,'expensePayments','[]'::jsonb);
 end if;
 paid_data:=revised||jsonb_build_object(case when mode='purchase' then 'payment' else 'priorPaid' end,ent.amount,
    'paymentMethod','카드','receiptPaidMethod','card','receiptCardKind','credit','receiptFundEntryId',ent.id::text,'cardApprovalKey',approval_key);
 update halla_restaurant_private.fund_entries set receipt_data=receipt_data||
   jsonb_build_object('classification_edit',jsonb_build_object('before',rec.row_data,'after',paid_data))
  where id=ent.id;
 update halla_restaurant_private.records set row_data=paid_data,version=nextval('halla_restaurant_private.record_version_seq')
  where store_name='transactions' and record_key=rec.record_key and version=rec.version;
 if not found then raise exception '다른 기기에서 변경된 거래입니다.';end if;
 update halla_restaurant_private.fund_entries set
  receipt_data=(receipt_data-'classification_edit')||jsonb_build_object('original',jsonb_build_array(original||jsonb_build_object('before',revised))),
  request_data=jsonb_set(request_data,'{payload}',(request_data->'payload')||jsonb_build_object('mode',mode,'group',group_name,'item',item_name,'supplier_id',supplier_id))
  where id=ent.id;
 update halla_restaurant_private.state set revision=revision+1,updated_at=now(),updated_by=auth.uid() where id;
 return halla_restaurant_private.fund_snapshot();
end $$;
revoke all on function halla_restaurant_private.card_cost_edit(jsonb,boolean) from public,anon,authenticated;
revoke all on function halla_restaurant_private.guard_card_approval_record() from public,anon,authenticated;
do $patch$
declare src text;
begin
 src:=pg_get_functiondef('halla_restaurant_private.fund_action(text,jsonb)'::regprocedure);
 if strpos(src,'card_cost_edit(p_data')=0 then
  if strpos(src,$old$ if p_action='read' then return halla_restaurant_private.fund_snapshot(); end if;$old$)=0 then raise exception 'Unexpected fund_action version';end if;
  execute replace(src,$old$ if p_action='read' then return halla_restaurant_private.fund_snapshot(); end if;$old$,
   $new$ if p_action='read' then return halla_restaurant_private.fund_snapshot(); end if;
 if p_action='card_cost_details' then return halla_restaurant_private.card_cost_edit(p_data,false); end if;
 if p_action='edit_card_cost' then return halla_restaurant_private.card_cost_edit(p_data,true); end if;$new$);
 end if;
end $patch$;
COMMIT;
