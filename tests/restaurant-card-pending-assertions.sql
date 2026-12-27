-- Run after restaurant-card-approval-assertions in the isolated pg_temp fixture.
do $test$
declare dt text:=((now() at time zone 'Asia/Seoul')::date-1)::text;
 aid uuid:='00000000-0000-4000-8000-000000000001';
 a uuid:='00000000-0000-4000-8000-000000000101';
 b uuid:='00000000-0000-4000-8000-000000000102';
 c uuid:='00000000-0000-4000-8000-000000000103';
 p jsonb; q jsonb; base bigint; records_before bigint; rejected boolean;
begin
 select coalesce(sum(amount),0) into base from pg_temp.fund_entries where cancelled_at is null and account_id=aid and kind='out';
 select count(*) into records_before from pg_temp.records where store_name='transactions';
 p:=jsonb_build_object('id',a,'account_id',aid,'approval',jsonb_build_object('date',dt,'amount',23456,'last4','0001','reference','55555555','name','테스트 미분류','industry','PG','time','10:00:00'),'mode','pending','group','','item','','supplier_id','','ids','[]'::jsonb);
 perform pg_temp.card_approval(p);perform pg_temp.card_approval(p);
 if (select count(*) from pg_temp.records where store_name='transactions')<>records_before then raise exception 'pending created a cost';end if;
 if (select sum(amount) from pg_temp.fund_entries where cancelled_at is null and account_id=aid and kind='out')<>base+23456 then raise exception 'wrong card amount';end if;
 rejected:=false;begin perform pg_temp.card_approval(p||jsonb_build_object('id',b));exception when others then rejected:=true;end;
 if not rejected then raise exception 'duplicate pending accepted';end if;
 q:=p||jsonb_build_object('mode','expense','group','소모품','item','주방용품');
 rejected:=false;begin perform pg_temp.card_approval(q||jsonb_build_object('approval',p->'approval'||'{"amount":23457}'::jsonb));exception when others then rejected:=true;end;
 if not rejected then raise exception 'pending amount changed';end if;
 perform pg_temp.card_approval(q);perform pg_temp.card_approval(q);
 if (select sum(amount) from pg_temp.fund_entries where cancelled_at is null and account_id=aid and kind='out')<>base+23456 then raise exception 'classification charged twice';end if;
 if (select count(*) from pg_temp.records where row_data->>'receiptFundEntryId'=a::text)<>1 then raise exception 'classification not linked';end if;
 rejected:=false;begin perform pg_temp.card_approval(q||'{"group":"다른 구분"}'::jsonb);exception when others then rejected:=true;end;
 if not rejected then raise exception 'classified entry changed';end if;
 p:=p||jsonb_build_object('id',b,'approval',p->'approval'||'{"reference":"55555556","amount":12345}'::jsonb);
 perform pg_temp.card_approval(p);
 insert into pg_temp.records(store_name,record_key,row_data) values('transactions','99',jsonb_build_object('id',99,'category','purchase','source','restaurant-manual-purchase','date',dt,'receiptDocumentKey','new-doc','receiptDocumentTotal',12345,'receiptReference','55555556','receiptPaidMethod','card','receiptCardKind','credit','supplierName','원본 업체','amount',12345,'payment',12345,'paymentDiscount',0));
 q:=p||jsonb_build_object('mode','link','ids','["99"]'::jsonb);perform pg_temp.card_approval(q);
 if (select sum(amount) from pg_temp.fund_entries where cancelled_at is null and account_id=aid and kind='out')<>base+23456+12345 then raise exception 'late receipt charged twice';end if;
 if (select row_data->>'receiptFundEntryId' from pg_temp.records where record_key='99')<>b::text then raise exception 'late receipt not linked';end if;
 p:=p||jsonb_build_object('id',c,'approval',p->'approval'||'{"reference":"55555557","amount":4321}'::jsonb);perform pg_temp.card_approval(p);
 update pg_temp.fund_entries set cancelled_at=now() where id=c;
 if (select sum(amount) from pg_temp.fund_entries where cancelled_at is null and account_id=aid and kind='out')<>base+23456+12345 then raise exception 'pending cancel failed';end if;
end $test$;
