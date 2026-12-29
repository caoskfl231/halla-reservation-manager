-- Synthetic deposit management test. All test data is rolled back.
begin;
do $test$
declare
 dt date:=(now() at time zone 'Asia/Seoul')::date;
 a uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); f uuid:=gen_random_uuid();
 pay_request uuid:=gen_random_uuid(); payment_entry uuid;
 expected jsonb; req jsonb; s jsonb;
begin
 perform set_config('request.jwt.claims',jsonb_build_object('sub',(select user_id from halla_ledger_private.members where role='owner' limit 1),'role','authenticated','aal','aal2')::text,true);
 perform public.halla_restaurant_funds('account',jsonb_build_object('id',a,'name','TEST deposit bank','kind','bank','opening_date',dt-5,'opening_balance',100000));
 s:=public.halla_restaurant_funds('deposit_create',jsonb_build_object('id',d,'name','TEST duplicate','date',dt-2,'amount',0,'total',30000,'opening',false));
 expected:=jsonb_build_object('name','TEST duplicate','contract_date',dt-2,'total',30000,'paid',0);
 req:=jsonb_build_object('id',gen_random_uuid(),'deposit_id',d,'expected',expected,'name','TEST corrected','date',dt-2,'total',40000);
 s:=public.halla_restaurant_funds('deposit_edit',req);
 if not exists(select 1 from jsonb_array_elements(s->'deposits') v where v->>'id'=d::text and v->>'name'='TEST corrected' and (v->>'total')::bigint=40000 and (v->>'paid')::bigint=0) then raise exception 'edit result incorrect';end if;
 perform public.halla_restaurant_funds('deposit_edit',req);
 begin
  perform public.halla_restaurant_funds('deposit_delete',jsonb_build_object('id',gen_random_uuid(),'deposit_id',d,'expected',expected));
  raise exception 'stale deletion accepted';
 exception when others then if sqlerrm not like '보증금 내역이 변경되었습니다.%' then raise;end if;end;
 expected:=jsonb_build_object('name','TEST corrected','contract_date',dt-2,'total',40000,'paid',0);
 req:=jsonb_build_object('id',gen_random_uuid(),'deposit_id',d,'expected',expected);
 s:=public.halla_restaurant_funds('deposit_delete',req);
 if exists(select 1 from jsonb_array_elements(s->'deposits') v where v->>'id'=d::text) or not exists(select 1 from halla_restaurant_private.deposits where id=d) then raise exception 'archive incorrect';end if;
 perform public.halla_restaurant_funds('deposit_delete',req);
 begin
  perform public.halla_restaurant_funds('deposit_pay',jsonb_build_object('id',gen_random_uuid(),'deposit_id',d,'date',dt,'amount',1,'account_id',a));
  raise exception 'archived deposit accepted payment';
 exception when others then if sqlerrm not like '삭제된 보증금에는 지급할 수 없습니다.%' then raise;end if;end;
 s:=public.halla_restaurant_funds('deposit_create',jsonb_build_object('id',f,'name','TEST paid','date',dt-2,'amount',0,'total',30000,'opening',false));
 s:=public.halla_restaurant_funds('deposit_pay',jsonb_build_object('id',pay_request,'deposit_id',f,'date',dt-1,'amount',15000,'account_id',a));
 select entry_id into strict payment_entry from halla_restaurant_private.deposit_requests where id=pay_request;
 expected:=jsonb_build_object('name','TEST paid','contract_date',dt-2,'total',30000,'paid',15000);
 begin
  perform public.halla_restaurant_funds('deposit_delete',jsonb_build_object('id',gen_random_uuid(),'deposit_id',f,'expected',expected));
  raise exception 'paid deletion accepted';
 exception when others then if sqlerrm not like '지급액이 있는 보증금은 삭제할 수 없습니다.%' then raise;end if;end;
 begin
  perform public.halla_restaurant_funds('deposit_edit',jsonb_build_object('id',gen_random_uuid(),'deposit_id',f,'expected',expected,'name','TEST paid','date',dt-2,'total',10000));
  raise exception 'edit below paid accepted';
 exception when others then if sqlerrm not like '보증금명, 계약일 및 총액을 확인해 주세요.%' then raise;end if;end;
 begin
  perform public.halla_restaurant_funds('deposit_edit',jsonb_build_object('id',gen_random_uuid(),'deposit_id',f,'expected',expected,'name','TEST paid','date',dt,'total',30000));
  raise exception 'edit after payment date accepted';
 exception when others then if sqlerrm not like '계약일은 기존 지급일 이후로 변경할 수 없습니다.%' then raise;end if;end;
 s:=public.halla_restaurant_funds('deposit_edit',jsonb_build_object('id',gen_random_uuid(),'deposit_id',f,'expected',expected,'name','TEST renamed','date',dt-2,'total',35000));
 if not exists(select 1 from jsonb_array_elements(s->'accounts') v where v->>'id'=a::text and (v->>'balance')::bigint=85000) or not exists(select 1 from jsonb_array_elements(s->'deposits') v where v->>'id'=f::text and (v->>'paid')::bigint=15000 and (v->>'total')::bigint=35000) then raise exception 'paid edit changed cash or payment';end if;
 perform public.halla_restaurant_funds('cancel',jsonb_build_object('id',payment_entry));
 expected:=jsonb_build_object('name','TEST renamed','contract_date',dt-2,'total',35000,'paid',0);
 s:=public.halla_restaurant_funds('deposit_delete',jsonb_build_object('id',gen_random_uuid(),'deposit_id',f,'expected',expected));
 if exists(select 1 from jsonb_array_elements(s->'deposits') v where v->>'id'=f::text) or not exists(select 1 from halla_restaurant_private.fund_entries where id=payment_entry and cancelled_at is not null) or not exists(select 1 from jsonb_array_elements(s->'accounts') v where v->>'id'=a::text and (v->>'balance')::bigint=100000) then raise exception 'archive or cancelled payment history incorrect';end if;
end $test$;
rollback;

