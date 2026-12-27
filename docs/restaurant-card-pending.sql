-- Pending card approvals: balance first, classification later. Existing rows unchanged.
BEGIN;
create or replace function halla_restaurant_private.card_approval(p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 eid uuid; aid uuid; amt bigint; dt date; ap jsonb; approval_key text;
 ref text; last4 text; merchant text; mk text; mode text; group_name text; item_name text;
 supplier_id text; supplier jsonb; new_supplier_id text; matches bigint;
 original jsonb:='[]'::jsonb; result_rows jsonb:='[]'::jsonb; all_ids jsonb;
 ent halla_restaurant_private.fund_entries%rowtype; acc halla_restaurant_private.fund_accounts%rowtype;
 rec record; data jsonb; old_data jsonb; paid numeric; sum_amount numeric:=0;
 doc_key text; chosen_count integer:=0; receipt_ref text; same_ref boolean; same_merchant boolean;
 next_id bigint; line_amount bigint; cat text; memo_text text; old_paid_method text;
begin
 perform halla_restaurant_private.require_member();
 perform 1 from halla_ledger_private.state where id for update;
 perform 1 from halla_restaurant_private.state where id for update;
 if jsonb_typeof(p_data) is distinct from 'object' or jsonb_typeof(p_data->'approval') is distinct from 'object' then raise exception '카드 승인정보를 확인해 주세요.';end if;
 eid:=(p_data->>'id')::uuid;aid:=(p_data->>'account_id')::uuid;ap:=p_data->'approval';
 amt:=(ap->>'amount')::bigint;dt:=(ap->>'date')::date;last4:=ap->>'last4';ref:=ltrim(ap->>'reference','0');
 if ref='' then ref:='0';end if;
 merchant:=btrim(ap->>'name');mk:=halla_restaurant_private.card_party_key(merchant);
 mode:=p_data->>'mode';group_name:=btrim(coalesce(p_data->>'group',''));item_name:=btrim(coalesce(p_data->>'item',''));
 if eid is null or aid is null or amt is null or amt not between 1 and 999999999999
 or dt is null or dt>(now() at time zone 'Asia/Seoul')::date
 or coalesce(last4,'') !~ '^[0-9]{4}$' or coalesce(ap->>'reference','') !~ '^[0-9]{4,20}$'
 or merchant is null or length(merchant) not between 1 and 160 or mk=''
 or mode is null or mode not in ('link','purchase','expense','pending') then raise exception '승인일·금액·카드 끝번호·승인번호를 확인해 주세요.';end if;
 approval_key:=last4||':'||dt::text||':'||ref||':'||amt::text;
 select * into ent from halla_restaurant_private.fund_entries where id=eid;
 if found then
  if ent.cancelled_at is null and ent.request_data->'payload'=p_data and ent.request_data->>'cardApprovalKey'=approval_key then return halla_restaurant_private.fund_snapshot();end if;
  -- Only an unclassified approval can transition in place; no amount changes.
  if (ent.cancelled_at is null and ent.kind='out' and ent.account_id=aid and ent.date=dt and ent.amount=amt
   and ent.request_data->>'cardApprovalKey'=approval_key and ent.request_data->'payload'->>'mode'='pending'
   and ent.request_data->'payload'->'approval'=ap and mode<>'pending') is not true then
   raise exception '저장 번호가 중복 또는 취소되었습니다.';end if;
 end if;
 select * into acc from halla_restaurant_private.fund_accounts where id=aid and not archived and kind='card';
 if not found or dt<acc.opening_date then raise exception '신용카드 장부 및 시작일을 확인해 주세요.';end if;
 if exists(select 1 from halla_restaurant_private.fund_entries e where e.cancelled_at is null and e.id<>eid and
  (e.request_data->>'cardApprovalKey'=approval_key or
   (e.account_id=aid and e.date=dt and e.amount=amt and e.kind in ('out','purchase') and not (e.request_data ? 'cardApprovalKey'))))
 then raise exception '같은 카드 승인 또는 기존 카드 사용 기록이 있습니다. 중복 등록할 수 없습니다.';end if;
 memo_text:=left(case when mode='pending' then '카드 미분류 · ' else '카드 사용 · ' end||merchant||' · '||coalesce(ap->>'industry','')||' · [카드승인:'||approval_key||']',1000);
 if mode='pending' then
  -- Include the approval in the card balance, without creating a cost record.
  insert into halla_restaurant_private.fund_entries(id,kind,date,account_id,amount,memo,request_data,receipt_data,created_by)
  values(eid,'out',dt,aid,amt,memo_text,jsonb_build_object('cardApprovalKey',approval_key,'payload',p_data),jsonb_build_object('original','[]'::jsonb),auth.uid());
  update halla_restaurant_private.state set revision=revision+1,updated_at=now(),updated_by=auth.uid() where id;
  return halla_restaurant_private.fund_snapshot();
 end if;
 if mode='link' then
  all_ids:=p_data->'ids';
  if jsonb_typeof(all_ids) is distinct from 'array' or jsonb_array_length(all_ids) not between 1 and 100 or (select count(distinct value) from jsonb_array_elements(all_ids))<>jsonb_array_length(all_ids) then raise exception '연결할 증빙을 확인해 주세요.';end if;
  for rec in select record_key,row_data from halla_restaurant_private.records
   where store_name='transactions' and record_key in (select to_jsonb((value#>>'{}')::bigint) from jsonb_array_elements(all_ids)) and row_data is not null
   order by record_key for update
  loop
   data:=rec.row_data;cat:=data->>'category';line_amount:=(data->>'amount')::bigint;
   if cat is null or cat not in ('expense','purchase') or data->>'date' is distinct from dt::text or line_amount is null or line_amount<=0 or data->>'source'='butcher-sales'
    or data ? 'receiptFundEntryId' or data ? 'cardApprovalKey'
    or (cat='expense' and (jsonb_typeof(data->'expensePayments') is distinct from 'array' or jsonb_array_length(data->'expensePayments')<>0))
    or coalesce((data->>'paymentDiscount')::numeric,0)<>0
    or exists(select 1 from halla_restaurant_private.fund_allocations a join halla_restaurant_private.fund_entries e on e.id=a.entry_id where a.purchase_id=(data->>'id')::bigint and e.cancelled_at is null)
   then raise exception '이미 지불되었거나 연결할 수 없는 증빙입니다.';end if;
   if cat='purchase' and data->>'source' is distinct from 'restaurant-manual-purchase' then raise exception '외부 매입만 카드 승인으로 연결할 수 있습니다.';end if;
   if cat='expense' and data->>'source' is distinct from 'restaurant-expenses' then raise exception '지출 증빙을 확인해 주세요.';end if;
   if chosen_count=0 then doc_key:=nullif(data->>'receiptDocumentKey','');
   elsif doc_key is null or data->>'receiptDocumentKey' is distinct from doc_key then raise exception '같은 증빙의 전체 품목을 선택하세요.';end if;
   receipt_ref:=nullif(ltrim(btrim(coalesce(data->>'receiptReference','')),'0'),'');
   same_ref:=receipt_ref is not null and receipt_ref=ref;
   same_merchant:=halla_restaurant_private.card_party_key(data->>'supplierName')=mk;
   if not same_ref and not (same_merchant and receipt_ref is null) then raise exception '승인번호 또는 거래처가 일치하지 않습니다.';end if;
   if data->>'receiptDocumentTotal' is not null and (data->>'receiptDocumentTotal')::numeric<>amt then raise exception '증빙 합계를 확인해 주세요.';end if;
   paid:=case when cat='purchase' then coalesce((data->>'payment')::numeric,0) else coalesce((data->>'priorPaid')::numeric,0) end;
   if paid<>0 and (paid<>line_amount or data->>'receiptPaidMethod' is distinct from 'card' or data->>'receiptCardKind'='debit') then
    raise exception '기존 결제 취소·부분결제 또는 체크카드 증빙을 확인해 주세요.';end if;
   original:=original||jsonb_build_array(jsonb_build_object('id',data->'id','before',data));
   result_rows:=result_rows||jsonb_build_array(data||jsonb_build_object(
    case when cat='purchase' then 'payment' else 'priorPaid' end,line_amount,
    'paymentMethod','카드','receiptPaidMethod','card','receiptCardKind','credit','receiptFundEntryId',eid::text,'cardApprovalKey',approval_key));
   chosen_count:=chosen_count+1;sum_amount:=sum_amount+line_amount;
  end loop;
  if chosen_count<>jsonb_array_length(all_ids) or sum_amount<>amt or
   (doc_key is not null and (select count(*) from halla_restaurant_private.records where store_name='transactions' and row_data->>'receiptDocumentKey'=doc_key)<>chosen_count)
  then raise exception '선택한 증빙의 전체 합계 또는 품목이 변경됐습니다.';end if;
 else
  if length(group_name) not between 1 and 60 or length(item_name)>120 then raise exception '매입·지출 세부 구분을 확인해 주세요.';end if;
  -- Check again under the same lock, including an OCR receipt whose merchant label differs
  -- but has the same approval reference and document total. Never create a second expense.
  if exists(select 1 from halla_restaurant_private.records r where r.store_name='transactions' and r.row_data->>'category' in ('purchase','expense')
   and r.row_data->>'date'=dt::text and
   (coalesce((r.row_data->>'receiptDocumentTotal')::numeric,(r.row_data->>'amount')::numeric,0)=amt)
   and (halla_restaurant_private.card_party_key(r.row_data->>'supplierName')=mk or
    nullif(ltrim(btrim(coalesce(r.row_data->>'receiptReference','')),'0'),'')=ref))
  then raise exception '같은 기존 매입·지출 증빙이 있습니다. 연결 방식을 선택해 주세요.';end if;
  if mode='purchase' then
   supplier_id:=p_data->>'supplier_id';
   if supplier_id='new' then
    if mk~'^할라(정육|축산)' then raise exception '할라축산은 정육점에서 먼저 등록해 주세요.';end if;
    select count(*),min(row_data->>'id') into matches,new_supplier_id from halla_restaurant_private.records
     where store_name='customers' and row_data is not null and coalesce(row_data->>'archived','false')<>'true' and coalesce(row_data->>'status','')<>'inactive'
     and (row_data->>'source'='restaurant-purchase-supplier' or row_data->>'type' like '%매입%') and halla_restaurant_private.card_party_key(row_data->>'name')=mk;
    if matches>1 then raise exception '같은 이름의 매입처가 여러 개입니다. 직접 선택해 주세요.';end if;
    if matches=1 then supplier_id:=new_supplier_id;
    else
     supplier_id:='restaurant-supplier:card:'||eid::text;
     supplier:=jsonb_build_object('id',supplier_id,'name',merchant,'type','매입처','group','기타','status','active','source','restaurant-purchase-supplier','openingBalance',0);
     insert into halla_restaurant_private.records(store_name,record_key,row_data) values('customers',to_jsonb(supplier_id),supplier);
    end if;
   end if;
   select row_data into supplier from halla_restaurant_private.records where store_name='customers' and row_data->>'id'=supplier_id and coalesce(row_data->>'archived','false')<>'true' and coalesce(row_data->>'status','')<>'inactive' and (row_data->>'source'='restaurant-purchase-supplier' or row_data->>'type' like '%매입%');
   if supplier is null or supplier_id='halla-butcher' or halla_restaurant_private.card_party_key(supplier->>'name')~'^할라(정육|축산)' then raise exception '등록된 외부 매입처를 확인해 주세요.';end if;
  end if;
  next_id:=halla_restaurant_private.reserve_transaction_id();
  old_data:=jsonb_build_object('id',next_id,'date',dt::text,'type','expense','category',mode,'supplierName',case when mode='purchase' then supplier->>'name' else merchant end,
   'itemName',coalesce(nullif(item_name,''),'카드 승인 합계 (품목 미확인)'),'unit','건','quantity',1,'unitPrice',amt,'amount',amt,'memo','카드 승인내역 인식',
   'receiptDocumentKey','card-approval:'||approval_key,'receiptLine',1,'receiptDocumentTotal',amt,'receiptDocumentType','card','receiptReference',ap->>'reference');
  if mode='purchase' then
   old_data:=old_data||jsonb_build_object('source','restaurant-manual-purchase','supplierId',supplier->'id','itemGroup',group_name,'payment',0,'paymentDiscount',0,'paymentMethod','미결제');
  else
   old_data:=old_data||jsonb_build_object('source','restaurant-expenses','expenseGroup',group_name,'expenseItemName',old_data->>'itemName','expenseItemCode','','priorPaid',0,'expensePayments','[]'::jsonb,'paymentMethod','미결제');
  end if;
  original:=jsonb_build_array(jsonb_build_object('id',next_id,'before',old_data,'new',true));
  result_rows:=jsonb_build_array(old_data||jsonb_build_object(case when mode='purchase' then 'payment' else 'priorPaid' end,amt,
   'paymentMethod','카드','receiptPaidMethod','card','receiptCardKind','credit','receiptFundEntryId',eid::text,'cardApprovalKey',approval_key));
 end if;
 -- One approval -> exactly one fund entry even when the OCR document has many lines.
 if ent.id is not null then
  update halla_restaurant_private.fund_entries set memo=memo_text,request_data=jsonb_build_object('cardApprovalKey',approval_key,'payload',p_data),
   receipt_data=jsonb_build_object('original',original) where id=eid;
 else
  insert into halla_restaurant_private.fund_entries(id,kind,date,account_id,amount,memo,request_data,receipt_data,created_by)
  values(eid,'out',dt,aid,amt,memo_text,jsonb_build_object('cardApprovalKey',approval_key,'payload',p_data),jsonb_build_object('original',original),auth.uid());
 end if;
 for data in select value from jsonb_array_elements(result_rows) loop
  insert into halla_restaurant_private.records(store_name,record_key,row_data)
   values('transactions',data->'id',data)
   on conflict(store_name,record_key) do update set row_data=excluded.row_data,version=nextval('halla_restaurant_private.record_version_seq');
 end loop;
 update halla_restaurant_private.state set revision=revision+1,updated_at=now(),updated_by=auth.uid() where id;
 return halla_restaurant_private.fund_snapshot();
end $$;

revoke all on function halla_restaurant_private.card_approval(jsonb) from public,anon,authenticated;
do $patch$
declare src text;
begin
 src:=pg_get_functiondef('halla_restaurant_private.fund_snapshot()'::regprocedure);
 if strpos(src,'''pending_cards''')=0 then
  if strpos(src,$old$return result||jsonb_build_object('card_mappings',$old$)=0 then
   raise exception 'Unexpected fund_snapshot version';
  end if;
  execute replace(src,$old$return result||jsonb_build_object('card_mappings',$old$,
   $new$return result||jsonb_build_object('pending_cards',coalesce((
       select jsonb_agg(jsonb_build_object('id',e.id,'account_id',e.account_id,'approval',e.request_data->'payload'->'approval') order by e.date desc,e.created_at desc)
       from halla_restaurant_private.fund_entries e where e.cancelled_at is null and e.request_data->'payload'->>'mode'='pending' and e.request_data ? 'cardApprovalKey'
      ),'[]'::jsonb))||jsonb_build_object('card_mappings',$new$);
 end if;
end $patch$;
COMMIT;
