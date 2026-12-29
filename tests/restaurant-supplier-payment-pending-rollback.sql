-- Only synthetic payment records; always roll back.
begin;
do $test$
declare
 dt date:=(now() at time zone 'Asia/Seoul')::date;
 bank uuid:=gen_random_uuid(); pay uuid:=gen_random_uuid(); updated uuid:=gen_random_uuid();
 sid text:='test-pending-'||gen_random_uuid(); pk bigint:=8000000000000000+floor(random()*1000000)::bigint;
 details jsonb; request jsonb; s jsonb;
begin
 perform set_config('request.jwt.claims',jsonb_build_object('sub',(select user_id from halla_ledger_private.members where role='owner' limit 1),'role','authenticated','aal','aal2')::text,true);
 perform public.halla_restaurant_funds('account',jsonb_build_object('id',bank,'name','TEST pending supplier bank','kind','bank','opening_date',dt-5,'opening_balance',100000));
 insert into halla_restaurant_private.fund_entries(id,kind,date,account_id,amount,memo,request_data,created_by)
 values(pay,'purchase',dt,bank,30000,'TEST supplier',jsonb_build_object('id',pay,'kind','purchase','purchaseMode','external','supplier_id',sid,'allocation_pending',true,'date',dt,'amount',30000,'account_id',bank),auth.uid());
 details:=public.halla_restaurant_funds('supplier_payment_details',jsonb_build_object('id',pay));
 if details->'expected'->'allocations'<>'[]'::jsonb or details->'rows'<>'[]'::jsonb then raise exception 'pending detail failed';end if;
 insert into halla_restaurant_private.records(store_name,record_key,row_data) values('transactions',to_jsonb(pk),jsonb_build_object('id',pk,'date',dt,'category','purchase','type','expense','source','restaurant-manual-purchase','supplierId',sid,'supplierName','TEST','itemName','test purchase','itemGroup','식자재','unit','개','quantity',1,'unitPrice',30000,'amount',30000,'payment',0));
 details:=public.halla_restaurant_funds('supplier_payment_details',jsonb_build_object('id',pay));
 if jsonb_array_length(details->'rows')<>1 then raise exception 'purchase not available';end if;
 request:=jsonb_build_object('id',updated,'original',pay,'expected',details->'expected','date',dt,'account_id',bank,'amount',30000,'memo','TEST linked','allocations',jsonb_build_array(jsonb_build_object('purchase_id',pk,'amount',30000)));
 s:=public.halla_restaurant_funds('supplier_payment_edit',request);
 if not exists(select 1 from halla_restaurant_private.fund_allocations where entry_id=updated and purchase_id=pk and amount=30000) or not exists(select 1 from jsonb_array_elements(s->'accounts') v where v->>'id'=bank::text and (v->>'balance')::bigint=70000) or exists(select 1 from halla_restaurant_private.fund_entries where id=updated and request_data ? 'allocation_pending') then raise exception 'pending link incorrect';end if;
end $test$;
rollback;
