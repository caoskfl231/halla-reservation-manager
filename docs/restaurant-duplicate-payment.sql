create or replace function halla_restaurant_private.check_butcher_payment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  payee text := new.request_data->>'restaurantPayee';
  description text := new.memo;
  expense jsonb;
begin
  if new.kind <> 'out' or new.cancelled_at is not null then return null; end if;
  if tg_op='UPDATE' and old.cancelled_at is null and old.date=new.date and old.amount=new.amount
     and old.request_data->>'restaurantPayee' is not distinct from payee and old.memo is not distinct from new.memo then
    return null;
  end if;
  if payee='other' then return null; end if;
  if new.expense_key is not null then
    select row_data into expense from halla_restaurant_private.records
      where store_name='transactions' and record_key=new.expense_key;
    description:=concat_ws(' ',expense->>'supplierName',expense->>'expenseItemName',expense->>'memo');
  end if;
  if coalesce(payee,'')='' and regexp_replace(description,'[[:space:]]','','g') like '%할라축산%' then
    payee:='butcher';
  end if;
  -- Older clients and internal deposit postings have no payee field.
  if not (new.request_data ? 'restaurantPayee') and payee is distinct from 'butcher' then return null; end if;
  if exists(select 1 from halla_restaurant_private.butcher_receipts() r
            where r.date=new.date and r.amount=new.amount) then
    if payee='butcher' then
      raise exception 'INVALID_DUPLICATE_RECEIPT 이미 정육점 수금에서 자동 반영된 할라축산 지불입니다. 중복으로 저장할 수 없습니다.';
    end if;
    raise exception 'INVALID_RECEIPT_PAYEE 같은 날짜와 금액의 정육점 수금이 있습니다. 지급처를 선택해 주세요.';
  end if;
  return null;
end $$;
revoke all on function halla_restaurant_private.check_butcher_payment() from public,anon,authenticated;
create trigger check_butcher_payment after insert or update on halla_restaurant_private.fund_entries
for each row execute function halla_restaurant_private.check_butcher_payment();