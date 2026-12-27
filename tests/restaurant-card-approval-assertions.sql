do $test$
declare
 dt text:=((now() at time zone 'Asia/Seoul')::date-1)::text;
 aid uuid:='00000000-0000-4000-8000-000000000001';
 bank uuid:='00000000-0000-4000-8000-000000000002';
 a uuid:='00000000-0000-4000-8000-000000000011';
 b uuid:='00000000-0000-4000-8000-000000000012';
 c uuid:='00000000-0000-4000-8000-000000000013';
 d uuid:='00000000-0000-4000-8000-000000000014';
 p jsonb; base jsonb; rejected boolean; existing jsonb; idn bigint;
begin
 insert into pg_temp.fund_accounts values(aid,'card',false,(dt::date-10),0),(bank,'bank',false,(dt::date-10),1000000);
 base:=jsonb_build_object('date',dt,'receiptDocumentKey','fixture-doc','receiptDocumentTotal',20000,'receiptReference','12345678','receiptPaidMethod','card','receiptCardKind','credit','paymentMethod','카드','supplierName','테스트 지점');
 insert into pg_temp.records(store_name,record_key,row_data) values
 ('transactions','1',base||'{"id":1,"category":"expense","source":"restaurant-expenses","amount":15000,"priorPaid":15000,"expensePayments":[]}'::jsonb),
 ('transactions','2',base||'{"id":2,"category":"purchase","source":"restaurant-manual-purchase","amount":5000,"payment":5000,"paymentDiscount":0}'::jsonb);
 p:=jsonb_build_object('id',a,'account_id',aid,'approval',jsonb_build_object('date',dt,'amount',20000,'last4','0001','reference','12345678','name','테스트 법인','industry','잡화'),'mode','link','ids','["1","2"]'::jsonb);
 perform pg_temp.card_approval(p);
 perform pg_temp.card_approval(p); -- same request retry
 if (select count(*) from pg_temp.fund_entries where cancelled_at is null)<>1 or (select count(*) from pg_temp.records where row_data->>'receiptFundEntryId'=a::text)<>2 then raise exception 'multiple lines must produce one card debit';end if;
 if (select sum(amount) from pg_temp.fund_entries where account_id=aid and cancelled_at is null)<>20000 then raise exception 'wrong card total';end if;
 if (select sum(coalesce((row_data->>'priorPaid')::int,(row_data->>'payment')::int)) from pg_temp.records where store_name='transactions')<>20000 then raise exception 'merchant double payment';end if;
 rejected:=false;begin perform pg_temp.card_approval(p||jsonb_build_object('id',b));exception when others then rejected:=true;end;
 if not rejected then raise exception 'duplicate approval accepted';end if;
 rejected:=false;begin update pg_temp.records set row_data=row_data||'{"amount":999}'::jsonb where record_key='1';exception when others then rejected:=true;end;
 if not rejected then raise exception 'linked record editable';end if;
 update pg_temp.fund_entries set cancelled_at=now() where id=a;
 if exists(select 1 from pg_temp.records where row_data ? 'receiptFundEntryId') or (select (row_data->>'priorPaid')::int from pg_temp.records where record_key='1')<>15000 then raise exception 'original paid receipt not restored';end if;
 p:=p||jsonb_build_object('id',b,'account_id',bank);
 rejected:=false;begin perform pg_temp.card_approval(p);exception when others then rejected:=true;end;
 if not rejected then raise exception 'card statement accepted in bank ledger';end if;
 -- A new approval creates one expense and one debit. Repeated import is blocked.
 p:=jsonb_build_object('id',b,'account_id',aid,'approval',jsonb_build_object('date',dt,'amount',90000,'last4','0001','reference','12345679','name','테스트주유소','industry','주유소'),'mode','expense','group','차량유지비','item','주유비');
 perform pg_temp.card_approval(p);
 if (select count(*) from pg_temp.records where row_data ? 'receiptFundEntryId')<>1 then raise exception 'new expense not linked';end if;
 if (select sum(amount) from pg_temp.fund_entries where cancelled_at is null)<>90000 then raise exception 'new approval must be posted only once';end if;
 -- A different approval with the same date/amount is distinct, and a new supplier is created.
 p:=jsonb_build_object('id',c,'account_id',aid,'approval',jsonb_build_object('date',dt,'amount',90000,'last4','0001','reference','12345680','name','테스트새매입처','industry','식자재'),'mode','purchase','group','식자재','supplier_id','new','item','야채');
 perform pg_temp.card_approval(p);
 if (select sum(amount) from pg_temp.fund_entries where cancelled_at is null)<>180000 then raise exception 'distinct approvals not conserved';end if;
 if not exists(select 1 from pg_temp.records where store_name='customers' and row_data->>'name'='테스트새매입처') then raise exception 'supplier not registered';end if;
 update pg_temp.fund_entries set cancelled_at=now() where id=c;
 if not exists(select 1 from pg_temp.records where store_name='transactions' and row_data->>'supplierName'='테스트새매입처' and (row_data->>'payment')::int=0 and not(row_data ? 'receiptFundEntryId')) then raise exception 'new purchase not restored as unpaid';end if;
 -- An unpaid supplier document can be settled without duplicate item entries.
 update pg_temp.records set row_data=row_data||'{"payment":0,"receiptPaidMethod":"","receiptCardKind":""}'::jsonb where record_key='2';
 update pg_temp.records set row_data=row_data||'{"priorPaid":0,"receiptPaidMethod":"","receiptCardKind":""}'::jsonb where record_key='1';
 p:=jsonb_build_object('id',d,'account_id',aid,'approval',jsonb_build_object('date',dt,'amount',20000,'last4','0001','reference','12345678','name','테스트 법인'),'mode','link','ids','["1","2"]'::jsonb);
 perform pg_temp.card_approval(p);
 if (select sum(coalesce((row_data->>'priorPaid')::int,(row_data->>'payment')::int)) from pg_temp.records where record_key in ('1','2'))<>20000 then raise exception 'unpaid receipt not settled';end if;
 update pg_temp.fund_entries set cancelled_at=now() where id=d;
 if (select sum(coalesce((row_data->>'priorPaid')::int,(row_data->>'payment')::int)) from pg_temp.records where record_key in ('1','2'))<>0 then raise exception 'unpaid status not restored';end if;
 -- Card bill repayment moves bank/card balances without creating a purchase.
 insert into pg_temp.fund_entries(id,kind,date,account_id,to_account_id,amount,memo,request_data)
 values('00000000-0000-4000-8000-000000000015','transfer',dt::date,bank,aid,90000,'카드대금','{}');
 rejected:=false;begin
  insert into pg_temp.fund_entries(id,kind,date,account_id,to_account_id,amount,memo,request_data)
  values('00000000-0000-4000-8000-000000000016','transfer',dt::date,bank,aid,90000,'카드대금','{}');
 exception when others then rejected:=true;end;
 if not rejected then raise exception 'repeated card repayment accepted';end if;
end $test$;
