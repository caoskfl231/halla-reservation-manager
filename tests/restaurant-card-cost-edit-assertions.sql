-- Isolated pg_temp fixture, run after creation of card approval and edit functions.
do $test$
declare
 aid uuid:='00000000-0000-4000-8000-000000000001';
 eid uuid:='00000000-0000-4000-8000-000000000010';
 p jsonb; d jsonb; r jsonb; rejected boolean;
begin
 insert into pg_temp.fund_accounts(id,kind,opening_date,opening_balance) values(aid,'card','2020-01-01',0);
 p:=jsonb_build_object('id',eid,'account_id',aid,'approval',jsonb_build_object('date','2026-12-17','amount',410000,'last4','0001','reference','10001001','name','테스트 주방','industry','주방기구점'),'mode','expense','group','장비비','item','품목 미확인');
 -- Use an already elapsed date regardless of server clock.
 p:=jsonb_set(p,'{approval,date}',to_jsonb(((now() at time zone 'Asia/Seoul')::date-1)::text));
 perform pg_temp.card_approval(p);
 d:=pg_temp.card_cost_edit(jsonb_build_object('id',eid),false);
 if d->>'mode'<>'expense' or d->>'group'<>'장비비' then raise exception 'wrong original details';end if;
 perform pg_temp.card_cost_edit(d||jsonb_build_object('mode','purchase','group','식자재','item','수정 품목','supplier_id','new'),true);
 select row_data into r from pg_temp.records where store_name='transactions';
 if r->>'category'<>'purchase' or r->>'itemGroup'<>'식자재' or (r->>'payment')::bigint<>410000 or r ? 'priorPaid' then raise exception 'expense to purchase failed';end if;
 if (select count(*) from pg_temp.fund_entries)<>1 or (select sum(amount) from pg_temp.fund_entries)<>410000 or (select count(*) from pg_temp.records where store_name='transactions')<>1 then raise exception 'duplicate cost or approval';end if;
 if (select receipt_data ? 'classification_edit' from pg_temp.fund_entries) then raise exception 'temporary authorization leaked';end if;
 rejected:=false;begin perform pg_temp.card_cost_edit(d||jsonb_build_object('mode','expense','group','기타'),true);exception when others then rejected:=true;end;
 if not rejected then raise exception 'stale version accepted';end if;
 rejected:=false;begin update pg_temp.records set row_data=row_data||'{"amount":1}'::jsonb where store_name='transactions';exception when others then rejected:=true;end;
 if not rejected then raise exception 'direct modification accepted';end if;
 d:=pg_temp.card_cost_edit(jsonb_build_object('id',eid),false);
 perform pg_temp.card_cost_edit(d||jsonb_build_object('mode','expense','group','소모품비','item','최종 수정 품목'),true);
 select row_data into r from pg_temp.records where store_name='transactions';
 if r->>'category'<>'expense' or r->>'expenseGroup'<>'소모품비' or (r->>'priorPaid')::bigint<>410000 or r ? 'payment' then raise exception 'purchase to expense failed';end if;
 update pg_temp.fund_entries set cancelled_at=now() where id=eid;
 select row_data into r from pg_temp.records where store_name='transactions';
 if r->>'expenseGroup'<>'소모품비' or r->>'itemName'<>'최종 수정 품목' or (r->>'priorPaid')::bigint<>0 or r ? 'cardApprovalKey' then raise exception 'cancel did not restore edited unpaid cost';end if;
end $test$;
select 'card_cost_edit: all isolated assertions passed' as result;
