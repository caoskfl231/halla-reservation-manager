-- Append inside the existing isolated card approval integration test DO block,
-- after repayment assertions and before its END. Apply the card-mapping migration
-- to pg_temp only, using the same transformed fund_action/snapshot and fixture.
 -- Existing approval 0001 can be linked only to the historical card ledger.
 rejected:=false;begin perform pg_temp.fund_action('card_map',jsonb_build_object('mappings',jsonb_build_array(jsonb_build_object('last4','0001','account_id',bank))));exception when others then rejected:=true;end;
 if not rejected then raise exception 'historical active approval moved to bank';end if;
 p:=jsonb_build_object('mappings',jsonb_build_array(jsonb_build_object('last4','0001','account_id',aid),jsonb_build_object('last4','0002','account_id',aid),jsonb_build_object('last4','0003','account_id',bank),jsonb_build_object('last4','0004','account_id','00000000-0000-4000-8000-000000000004','new_account',jsonb_build_object('id','00000000-0000-4000-8000-000000000004','name','테스트새카드','kind','card','opening_date',dt,'opening_balance',-40000))));
 perform pg_temp.fund_action('card_map',p);perform pg_temp.fund_action('card_map',p); -- idempotent retry
 if jsonb_array_length(pg_temp.fund_snapshot()->'card_mappings')<>4 then raise exception 'mapping snapshot is incomplete';end if;
 if (select opening_balance from pg_temp.fund_accounts where id='00000000-0000-4000-8000-000000000004')<>-40000 then raise exception 'new account opening balance lost';end if;
 p:=jsonb_build_object('id','00000000-0000-4000-8000-000000000021','account_id',aid,'approval',jsonb_build_object('date',dt,'amount',12000,'last4','0002','reference','90000001','name','테스트주유소'),'mode','expense','group','차량유지비','item','주유비');
 perform pg_temp.fund_action('card_approval_mapped',p);
 rejected:=false;begin perform pg_temp.fund_action('card_approval_mapped',p||jsonb_build_object('id','00000000-0000-4000-8000-000000000022','account_id','00000000-0000-4000-8000-000000000004'));exception when others then rejected:=position('카드 장부 연결이 변경' in sqlerrm)>0;end;
 if not rejected then raise exception 'mapped approval accepted in wrong ledger';end if;
 rejected:=false;begin perform pg_temp.fund_action('card_approval_mapped',p||jsonb_build_object('approval',(p->'approval')||'{"last4":"0003"}'));exception when others then rejected:=position('카드 장부 연결이 변경' in sqlerrm)>0;end;
 if not rejected then raise exception 'debit mapping accepted via credit route';end if;
 rejected:=false;begin perform pg_temp.fund_action('card_approval_mapped',p||jsonb_build_object('approval',(p->'approval')||'{"last4":"9999"}'));exception when others then rejected:=position('카드 끝번호를 장부에 먼저' in sqlerrm)>0;end;
 if not rejected then raise exception 'unmapped approval accepted';end if;
 rejected:=false;begin perform pg_temp.fund_action('card_map',jsonb_build_object('mappings',jsonb_build_array(jsonb_build_object('last4','0002','account_id',bank,'expected_account',aid))));exception when others then rejected:=true;end;
 if not rejected then raise exception 'mapped historical approval reassigned';end if;
 -- A stale edit without the expected account never overwrites another device.
 rejected:=false;begin perform pg_temp.fund_action('card_map',jsonb_build_object('mappings',jsonb_build_array(jsonb_build_object('last4','0004','account_id',aid))));exception when others then rejected:=true;end;
 if not rejected then raise exception 'stale mapping overwrite allowed';end if;
 p:=p||jsonb_build_object('id','00000000-0000-4000-8000-000000000023','account_id','00000000-0000-4000-8000-000000000004','approval',(p->'approval')||'{"last4":"0004","reference":"90000003","amount":13000,"name":"테스트다른주유소"}');
 perform pg_temp.fund_action('card_approval_mapped',p);
 if (pg_temp.fund_snapshot()->'balances'->>'00000000-0000-4000-8000-000000000004')::numeric<>-53000 then raise exception 'new card did not receive routed approval';end if;
