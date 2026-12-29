-- Roll back synthetic ledger changes; real records are not modified.
begin;
do $test$
declare
 dt date:=(now() at time zone 'Asia/Seoul')::date;
 a uuid:=gen_random_uuid(); old_id uuid:=gen_random_uuid(); edit_id uuid:=gen_random_uuid(); edit2 uuid:=gen_random_uuid();
 pk bigint:=8000000000000000+floor(random()*1000000)::bigint; pk2 bigint:=pk+1000001;
 sid text:='TEST supplier-edit-'||gen_random_uuid(); s jsonb; details jsonb; req jsonb; row_before jsonb; row_after jsonb; version_before bigint;
begin
 perform set_config('request.jwt.claims',jsonb_build_object('sub',(select user_id from halla_ledger_private.members where role='owner' limit 1),'role','authenticated','aal','aal2')::text,true);
 perform public.halla_restaurant_funds('account',jsonb_build_object('id',a,'name','TEST payment edit bank','kind','bank','opening_date',dt-5,'opening_balance',100000));
 insert into halla_restaurant_private.records(store_name,record_key,row_data) values
 ('transactions',to_jsonb(pk),jsonb_build_object('id',pk,'date',dt-2,'category','purchase','type','expense','source','restaurant-manual-purchase','supplierId',sid,'supplierName','TEST','itemGroup','양념','itemName','TEST A','unit','개','quantity',1,'unitPrice',20000,'amount',20000,'payment',0,'memo','')),
 ('transactions',to_jsonb(pk2),jsonb_build_object('id',pk2,'date',dt-1,'category','purchase','type','expense','source','restaurant-manual-purchase','supplierId',sid,'supplierName','TEST','itemGroup','양념','itemName','TEST B','unit','개','quantity',1,'unitPrice',15000,'amount',15000,'payment',0,'memo',''));
 s:=public.halla_restaurant_funds('bank_purchase',jsonb_build_object('id',old_id,'kind','purchase','purchaseMode','external','supplier_id',sid,'account_id',a,'date',dt,'amount',25000,'memo','TEST payment'));
 details:=public.halla_restaurant_funds('supplier_payment_details',jsonb_build_object('id',old_id));
 if (details->'expected'->>'amount')::bigint<>25000 or jsonb_array_length(details->'rows')<>2 then raise exception 'detail load failed';end if;
 req:=jsonb_build_object('id',edit_id,'original',old_id,'expected',details->'expected','date',dt,'account_id',a,'amount',25000,'memo','TEST edited','allocations',jsonb_build_array(jsonb_build_object('purchase_id',pk,'amount',15000),jsonb_build_object('purchase_id',pk2,'amount',10000)));
 s:=public.halla_restaurant_funds('supplier_payment_edit',req);
 if not exists(select 1 from jsonb_array_elements(s->'accounts') v where v->>'id'=a::text and (v->>'balance')::bigint=75000) or not exists(select 1 from halla_restaurant_private.fund_entries where id=old_id and cancelled_at is not null) or not exists(select 1 from halla_restaurant_private.fund_allocations where entry_id=edit_id and purchase_id=pk and amount=15000) then raise exception 'reallocation failed or cash changed';end if;
 perform public.halla_restaurant_funds('supplier_payment_edit',req);
 begin
  perform public.halla_restaurant_funds('supplier_payment_edit',req||jsonb_build_object('id',gen_random_uuid()));
  raise exception 'stale edit accepted';
 exception when others then if sqlerrm not like '외부 매입처 지불내역만 수정할 수 있습니다.%' then raise;end if;end;
 select row_data,version into row_before,version_before from halla_restaurant_private.records where store_name='transactions' and record_key=to_jsonb(pk);
 row_after:=row_before||jsonb_build_object('itemName','TEST corrected A','unitPrice',15000,'amount',15000);
 perform halla_restaurant_private.patch_records(jsonb_build_array(jsonb_build_object('store','transactions','key',pk,'expected_version',version_before,'data',row_after)));
 if not exists(select 1 from halla_restaurant_private.records where store_name='transactions' and record_key=to_jsonb(pk) and row_data->>'itemName'='TEST corrected A') then raise exception 'linked purchase correction failed';end if;
 begin
  update halla_restaurant_private.records set row_data=row_after||jsonb_build_object('unitPrice',14000,'amount',14000) where store_name='transactions' and record_key=to_jsonb(pk);
  raise exception 'purchase below paid accepted';
 exception when others then if sqlerrm not like '지불 연결을 유지하려면%' then raise;end if;end;
 details:=public.halla_restaurant_funds('supplier_payment_details',jsonb_build_object('id',edit_id));
 req:=jsonb_build_object('id',edit2,'original',edit_id,'expected',details->'expected','date',dt,'account_id',a,'amount',26000,'memo','TEST corrected payment','allocations',jsonb_build_array(jsonb_build_object('purchase_id',pk,'amount',15000),jsonb_build_object('purchase_id',pk2,'amount',11000)));
 begin
  perform public.halla_restaurant_funds('supplier_payment_edit',req||jsonb_build_object('allocations',jsonb_build_array(jsonb_build_object('purchase_id',pk,'amount',16000),jsonb_build_object('purchase_id',pk2,'amount',10000))));
  raise exception 'overallocated purchase accepted';
 exception when others then if sqlerrm not like '품목의 남은 미지급금을 초과합니다.%' then raise;end if;end;
 s:=public.halla_restaurant_funds('supplier_payment_edit',req);
 if not exists(select 1 from jsonb_array_elements(s->'accounts') v where v->>'id'=a::text and (v->>'balance')::bigint=74000) or (select count(*) from halla_restaurant_private.fund_entries where account_id=a and cancelled_at is null)<>1 then raise exception 'changed amount counted incorrectly';end if;
end $test$;
rollback;
