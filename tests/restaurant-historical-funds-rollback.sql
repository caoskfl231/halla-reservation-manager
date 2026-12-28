-- Execute in a transaction and roll back. Uses only synthetic accounts and records.
-- No sequence values are allocated here; no test rows should be committed.
begin;
do $test$
declare
 dt date:=(now() at time zone 'Asia/Seoul')::date;
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
 past uuid:=gen_random_uuid(); current_tx uuid:=gen_random_uuid(); tr uuid:=gen_random_uuid();
 edit_id uuid:=gen_random_uuid(); exp uuid:=gen_random_uuid(); pp uuid:=gen_random_uuid(); approval uuid:=gen_random_uuid();
 sid text:='test-historical-'||gen_random_uuid();
 pk bigint:=8000000000000000+floor(random()*1000000)::bigint; ek bigint:=pk+1000001;
 req jsonb; s jsonb; blocked boolean; ref text:=lpad(floor(random()*100000000)::bigint::text,8,'0');
begin
 perform set_config('request.jwt.claims',jsonb_build_object('sub',(select user_id from halla_ledger_private.members where role='owner' limit 1),'role','authenticated','aal','aal2')::text,true);
 perform 1 from halla_ledger_private.state where id for update;
 perform 1 from halla_restaurant_private.state where id for update;
 perform public.halla_restaurant_funds('account',jsonb_build_object('id',a,'name','TEST historical bank','kind','bank','opening_date',dt-5,'opening_balance',1000000));
 perform public.halla_restaurant_funds('account',jsonb_build_object('id',b,'name','TEST historical cash','kind','cash','opening_date',dt-15,'opening_balance',200000));
 perform public.halla_restaurant_funds('account',jsonb_build_object('id',c,'name','TEST historical credit','kind','card','opening_date',dt-5,'opening_balance',-100000));
 req:=jsonb_build_object('id',past,'kind','out','date',dt-11,'account_id',a,'amount',100000,'memo','TEST prior transaction');
 s:=public.halla_restaurant_funds('post',req);
 if (select (v->>'balance')::numeric from jsonb_array_elements(s->'accounts') v where v->>'id'=a::text)<>1000000 then raise exception 'historical out duplicated opening balance';end if;
 if not exists(select from jsonb_array_elements(s->'entries') v where v->>'id'=past::text and v->>'date'=(dt-11)::text and (v->>'before_opening')::boolean) then raise exception 'historical transaction missing';end if;
 perform public.halla_restaurant_funds('post',req);
 if (select count(*) from halla_restaurant_private.fund_entries where id=past)<>1 then raise exception 'duplicate retry';end if;
 s:=public.halla_restaurant_funds('post',jsonb_build_object('id',current_tx,'kind','out','date',dt-5,'account_id',a,'amount',30000));
 if (select (v->>'balance')::numeric from jsonb_array_elements(s->'accounts') v where v->>'id'=a::text)<>970000 then raise exception 'opening date should be included';end if;
 s:=public.halla_restaurant_funds('post',jsonb_build_object('id',tr,'kind','transfer','date',dt-10,'account_id',a,'to_account_id',b,'amount',20000));
 if (select (v->>'balance')::numeric from jsonb_array_elements(s->'accounts') v where v->>'id'=a::text)<>970000 or
 (select (v->>'balance')::numeric from jsonb_array_elements(s->'accounts') v where v->>'id'=b::text)<>220000 then raise exception 'mixed opening transfer balances';end if;
 if not exists(select from jsonb_array_elements(s->'entries') v where v->>'id'=tr::text and (v->>'before_opening')::boolean and not (v->>'to_before_opening')::boolean) then raise exception 'transfer flags incorrect';end if;
 s:=public.halla_restaurant_funds('edit_entry',jsonb_build_object('id',edit_id,'original',current_tx,'kind','out','date',dt-12,'account_id',a,'amount',30000));
 if (select (v->>'balance')::numeric from jsonb_array_elements(s->'accounts') v where v->>'id'=a::text)<>1000000 then raise exception 'historical edit failed to remove current debit';end if;
 perform public.halla_restaurant_funds('cancel',jsonb_build_object('id',edit_id));
 -- Historical expenses can be paid through an existing account without debiting it again.
 insert into halla_restaurant_private.records(store_name,record_key,row_data) values
 ('transactions',to_jsonb(ek),jsonb_build_object('id',ek,'date',dt-11,'category','expense','type','expense','source','restaurant-expenses','expenseGroup','소모품','expenseItemName','TEST','itemName','TEST','amount',12000,'priorPaid',0,
 'expensePayments',jsonb_build_array(jsonb_build_object('id',exp,'date',dt-11,'amount',12000,'kind','bank','account',a))));
 s:=halla_restaurant_private.fund_snapshot();
 if (select (v->>'balance')::numeric from jsonb_array_elements(s->'accounts') v where v->>'id'=a::text)<>1000000 or
 not exists(select from jsonb_array_elements(s->'entries') v where v->>'id'=exp::text and v->>'linked_source'='expense' and (v->>'before_opening')::boolean) then raise exception 'historical expense payment not linked';end if;
 -- An older supplier payment still allocates to the unpaid purchase.
 insert into halla_restaurant_private.records(store_name,record_key,row_data) values
 ('transactions',to_jsonb(pk),jsonb_build_object('id',pk,'source','restaurant-manual-purchase','category','purchase','type','expense','supplierId',sid,'supplierName','TEST supplier','date',dt-13,'amount',25000,'payment',0,'paymentDiscount',0));
 req:=jsonb_build_object('id',pp,'kind','purchase','account_id',a,'amount',25000,'date',dt-11,'purchaseMode','external','supplier_id',sid);
 s:=public.halla_restaurant_funds('bank_purchase',req);
 if (select (v->>'balance')::numeric from jsonb_array_elements(s->'accounts') v where v->>'id'=a::text)<>1000000 or
 (select amount from halla_restaurant_private.fund_allocations where entry_id=pp and purchase_id=pk)<>25000 then raise exception 'historical supplier payment not allocated';end if;
 blocked:=false;begin perform public.halla_restaurant_funds('bank_purchase',req||jsonb_build_object('id',gen_random_uuid()));exception when others then blocked:=true;end;if not blocked then raise exception 'duplicate supplier payment';end if;
 -- Old card approvals remain classifiable without double-counting the opening debt.
 req:=jsonb_build_object('id',approval,'account_id',c,'approval',jsonb_build_object('date',dt-11,'amount',12345,'last4','0000','reference',ref,'name','TEST historical card','industry','PG'),'mode','pending','ids','[]'::jsonb);
 s:=halla_restaurant_private.card_approval(req);
 if (select (v->>'balance')::numeric from jsonb_array_elements(s->'accounts') v where v->>'id'=c::text)<>-100000 or
 not exists(select from jsonb_array_elements(s->'pending_cards') v where v->>'id'=approval::text) then raise exception 'historical card approval not saved safely';end if;
 blocked:=false;begin perform halla_restaurant_private.card_approval(req||jsonb_build_object('id',gen_random_uuid()));exception when others then blocked:=true;end;if not blocked then raise exception 'duplicate approval';end if;
 -- Existing historical rows must not make an unchanged account start date uneditable.
 perform public.halla_restaurant_funds('account',jsonb_build_object('id',a,'version',1,'name','TEST historical bank renamed','kind','bank','opening_date',dt-5,'opening_balance',1000000));
 blocked:=false;begin perform public.halla_restaurant_funds('account',jsonb_build_object('id',a,'version',2,'name','TEST historical bank renamed','kind','bank','opening_date',dt-14,'opening_balance',1000000));exception when others then blocked:=true;end;if not blocked then raise exception 'silent inclusion boundary change';end if;
 blocked:=false;begin perform public.halla_restaurant_funds('post',jsonb_build_object('id',gen_random_uuid(),'kind','out','date',dt+1,'account_id',a,'amount',100));exception when others then blocked:=true;end;if not blocked then raise exception 'future date accepted';end if;
end $test$;
rollback;
select 'historical transaction, balance, transfer, edit, expense, purchase, card, duplicates: PASS (rolled back)' as result;
