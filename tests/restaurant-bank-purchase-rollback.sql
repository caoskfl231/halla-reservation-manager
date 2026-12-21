-- Run on a disposable DB or with explicit permission for a rollback-only integration check.
-- No test rows are committed; sequence values can advance.
begin;
select set_config('request.jwt.claims',jsonb_build_object('sub',(select user_id from halla_ledger_private.members where role='owner' limit 1),'aal','aal2')::text,true);
do $test$
declare aid uuid:=gen_random_uuid(); eid uuid:=gen_random_uuid(); sid text:='test-purchase-'||gen_random_uuid();
 dt date:=(now() at time zone 'Asia/Seoul')::date;
 p1 bigint:=8000000000000000+floor(random()*1000000)::bigint; p2 bigint:=p1+1000001;
 request jsonb; s jsonb; before_due numeric; before_balance numeric; tid bigint; ck jsonb; code text;
 butcher_id uuid:=gen_random_uuid(); butcher_amt bigint:=21879;
begin
 perform 1 from halla_ledger_private.state where id for update;
 perform 1 from halla_restaurant_private.state where id for update;
 insert into halla_restaurant_private.fund_accounts(id,name,kind,opening_date,opening_balance)
 values(aid,'TEST bank','bank',dt-10,1000000);
 insert into halla_restaurant_private.records(store_name,record_key,row_data) values
 ('transactions',to_jsonb(p1),jsonb_build_object('id',p1,'source','restaurant-manual-purchase','category','purchase','type','expense','supplierId',sid,'supplierName','TEST supplier','date',dt-2,'amount',100000,'payment',20000,'paymentDiscount',5000)),
 ('transactions',to_jsonb(p2),jsonb_build_object('id',p2,'source','restaurant-manual-purchase','category','purchase','type','expense','supplierId',sid,'supplierName','TEST supplier','date',dt-1,'amount',50000,'payment',0));
 request:=jsonb_build_object('id',eid,'kind','purchase','account_id',aid,'amount',100000,'date',dt,'purchaseMode','external','supplier_id',sid);
 s:=halla_restaurant_private.fund_action('bank_purchase',request);
 if (select (v->>'balance')::numeric from jsonb_array_elements(s->'accounts') v where v->>'id'=aid::text)<>900000 then raise exception 'external account debit mismatch';end if;
 if (select amount from halla_restaurant_private.fund_allocations where entry_id=eid and purchase_id=p1)<>75000 or
 (select amount from halla_restaurant_private.fund_allocations where entry_id=eid and purchase_id=p2)<>25000 then raise exception 'FIFO, manual payment and discount mismatch';end if;
 if (select count(*) from jsonb_array_elements(s->'entries') v where v->>'id'=eid::text and v->>'linked_source'='supplier-payment')<>1 then raise exception 'missing supplier history'; end if;
 if s is distinct from halla_restaurant_private.fund_action('bank_purchase',request) then raise exception 'retry changed state';end if;
 begin
 perform halla_restaurant_private.fund_action('bank_purchase',request||jsonb_build_object('id',gen_random_uuid()));
 raise exception 'duplicate accepted';
 exception when others then if sqlerrm='duplicate accepted' then raise; end if;end;
 begin
 perform halla_restaurant_private.fund_action('bank_purchase',request||jsonb_build_object('id',gen_random_uuid(),'amount',25001));
 raise exception 'overpayment accepted';
 exception when others then if sqlerrm='overpayment accepted' then raise; end if;end;
 begin
 update halla_restaurant_private.records set row_data=row_data||'{"amount":100001}'::jsonb where store_name='transactions' and record_key=to_jsonb(p1);
 raise exception 'allocated purchase edit accepted';
 exception when others then if sqlerrm='allocated purchase edit accepted' then raise; end if;end;
 s:=halla_restaurant_private.fund_action('cancel',jsonb_build_object('id',eid));
 if (select (v->>'balance')::numeric from jsonb_array_elements(s->'accounts') v where v->>'id'=aid::text)<>1000000 or exists(select 1 from jsonb_array_elements(s->'allocations') v where v->>'entry_id'=eid::text) then raise exception 'external cancellation did not restore balance';end if;
 -- The butcher test uses a synthetic sale and new receiving payment, rolled back together.
 select customer_key into strict ck from halla_restaurant_private.sales_bridge_config where id;
 select v->>'code' into code from jsonb_array_elements(s->'butcher_accounts') v where v->>'kind'='bank' limit 1;
 if code is null then raise exception 'test needs active butcher bank account';end if;
 while exists(select 1 from halla_restaurant_private.butcher_receipts() r where r.date=dt and r.amount=butcher_amt) loop butcher_amt:=butcher_amt+1;end loop;
 tid:=halla_ledger_private.reserve_transaction_id();
 before_due:=(s->>'butcher_receivable')::numeric;
 insert into halla_ledger_private.records(store_name,record_key,row_data)
 values('transactions',to_jsonb(tid),jsonb_build_object('id',tid,'type','income','category','sales','source','test-bank-payment','supplierId',ck,'date',dt,'amount',greatest(0,-before_due)+100000,'payment',0,'paymentDiscount',0,'itemName','TEST','quantity',1,'unitPrice',100000,'unit','개'));
 s:=halla_restaurant_private.fund_snapshot();before_due:=(s->>'butcher_receivable')::numeric;
 select (v->>'balance')::numeric into before_balance from jsonb_array_elements(s->'accounts') v where v->>'id'=aid::text;
 request:=jsonb_build_object('id',butcher_id,'kind','purchase','account_id',aid,'amount',butcher_amt,'date',dt,'purchaseMode','butcher','supplier_id','halla-butcher','butcher_account',code);
 s:=halla_restaurant_private.fund_action('bank_purchase',request);
 if (s->>'butcher_receivable')::numeric<>before_due-butcher_amt then raise exception 'butcher due mismatch';end if;
 if (select (v->>'balance')::numeric from jsonb_array_elements(s->'accounts') v where v->>'id'=aid::text)<>before_balance-butcher_amt then raise exception 'butcher debit mismatch';end if;
 if (select count(*) from jsonb_array_elements(s->'entries') v where v->>'source_id'=(select butcher_tx_id::text from halla_restaurant_private.fund_entries where id=butcher_id))<>1 then raise exception 'virtual receipt duplicated';end if;
 if s is distinct from halla_restaurant_private.fund_action('bank_purchase',request) then raise exception 'butcher retry changed state';end if;
 s:=halla_restaurant_private.fund_action('cancel',jsonb_build_object('id',butcher_id));
 if (s->>'butcher_receivable')::numeric<>before_due or (select (v->>'balance')::numeric from jsonb_array_elements(s->'accounts') v where v->>'id'=aid::text)<>before_balance then raise exception 'butcher cancellation did not restore balances';end if;
end $test$;
select 'bank purchase settlement tests passed' result;
rollback;
