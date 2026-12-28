-- Existing account opening balances are the balances immediately before the opening date.
-- Historical entries remain visible and can settle costs, but do not affect balances before that date.
-- Exact guarded source edits preserve deployed authentication, duplicate checks, and linked-payment logic.
-- Apply once after the card-cost-edit migration. If any source fragment is missing, abort atomically.
do $historical_funds$
declare f regprocedure; def text; edit record;
begin
 for edit in select * from (values
  ('halla_restaurant_private.fund_snapshot()', $old$'source_id',e.butcher_tx_id) data$old$, $new$'source_id',e.butcher_tx_id,
 'before_opening',coalesce((select e.date<a.opening_date from halla_restaurant_private.fund_accounts a where a.id=e.account_id),false),
 'to_before_opening',coalesce((select e.date<a.opening_date from halla_restaurant_private.fund_accounts a where a.id=e.to_account_id),false)) data$new$, 1),
  ('halla_restaurant_private.fund_snapshot()', $old$from halla_restaurant_private.fund_entries e where e.cancelled_at is null and (e.account_id=a.id or e.to_account_id=a.id)),0)$old$, $new$from halla_restaurant_private.fund_entries e where e.cancelled_at is null and e.date>=a.opening_date and (e.account_id=a.id or e.to_account_id=a.id)),0)$new$, 1),
  ('halla_restaurant_private.fund_action(text,jsonb)', $old$if exists(select 1 from halla_restaurant_private.fund_entries where (account_id=aid or to_account_id=aid) and date<dt and cancelled_at is null) then raise exception '거래일보다 늦은 시작일로 변경할 수 없습니다.'; end if;$old$, $new$if dt<>acc.opening_date and exists(select 1 from halla_restaurant_private.fund_entries where (account_id=aid or to_account_id=aid) and cancelled_at is null and (date>=acc.opening_date) is distinct from (date>=dt)) then raise exception '등록된 거래의 잔액 반영 기준이 달라져 시작일을 변경할 수 없습니다.'; end if;$new$, 1),
  ('halla_restaurant_private.fund_action(text,jsonb)', $old$if not found or dt<acc.opening_date then raise exception '사용 중인 계좌를 선택하고 시작일 이후로 입력해 주세요.'; end if;$old$, $new$if not found then raise exception '사용 중인 계좌를 선택해 주세요.'; end if;$new$, 1),
  ('halla_restaurant_private.fund_action(text,jsonb)', $old$where id=dest and not archived and opening_date<=dt$old$, $new$where id=dest and not archived$new$, 1),
  ('halla_restaurant_private.fund_action(text,jsonb)', $old$or dt is null or dt>(now() at time zone 'Asia/Seoul')::date$old$, $new$or dt is null or not isfinite(dt) or dt>(now() at time zone 'Asia/Seoul')::date$new$, 2),
  ('halla_restaurant_private.bank_purchase_payment(jsonb)', $old$if not found or dt<acc.opening_date then raise exception '사용 중인 출금 계좌 및 시작일을 확인해 주세요.'; end if;$old$, $new$if not found then raise exception '사용 중인 출금 계좌를 확인해 주세요.'; end if;$new$, 1),
  ('halla_restaurant_private.bank_purchase_payment(jsonb)', $old$or dt is null or dt>(now() at time zone 'Asia/Seoul')::date$old$, $new$or dt is null or not isfinite(dt) or dt>(now() at time zone 'Asia/Seoul')::date$new$, 1),
  ('halla_restaurant_private.card_approval(jsonb)', $old$if not found or dt<acc.opening_date then raise exception '신용카드 장부 및 시작일을 확인해 주세요.';end if;$old$, $new$if not found then raise exception '사용 중인 신용카드 장부를 확인해 주세요.';end if;$new$, 1),
  ('halla_restaurant_private.card_approval(jsonb)', $old$or dt is null or dt>(now() at time zone 'Asia/Seoul')::date$old$, $new$or dt is null or not isfinite(dt) or dt>(now() at time zone 'Asia/Seoul')::date$new$, 1),
  ('halla_restaurant_private.sync_expense_payments()', $old$if not found or acc.kind is distinct from p->>'kind' or paid_on<acc.opening_date$old$, $new$if not found or acc.kind is distinct from p->>'kind'$new$, 1),
  ('halla_restaurant_private.sync_expense_payments()', $old$raise exception '결제 계좌 및 시작일을 확인해 주세요.';$old$, $new$raise exception '결제 계좌를 확인해 주세요.';$new$, 1)
 ) as p(signature,original,replacement,expected_count)
 loop
  f:=to_regprocedure(edit.signature);
  if f is null then raise exception 'Missing expected function: %',edit.signature; end if;
  def:=pg_get_functiondef(f);
  if (length(def)-length(replace(def,edit.original,'')))/length(edit.original)<>edit.expected_count then
   raise exception 'Unexpected function version: %',edit.signature;
  end if;
  execute replace(def,edit.original,edit.replacement);
 end loop;
end $historical_funds$;
