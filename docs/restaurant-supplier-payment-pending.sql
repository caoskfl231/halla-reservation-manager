-- Preserve unallocated real supplier payments without inventing new purchase invoices.
-- Only explicitly marked, wholly unallocated payments can be reconnected in the existing editor.
create table halla_restaurant_private.fund_reconciliation_audit (
 id uuid primary key default gen_random_uuid(),
 reason text not null,
 created_at timestamptz not null default now(),
 created_by uuid,
 before_snapshot jsonb not null
);
alter table halla_restaurant_private.fund_reconciliation_audit enable row level security;
revoke all on halla_restaurant_private.fund_reconciliation_audit from public,anon,authenticated;
do $patch$
declare src text:=pg_get_functiondef('halla_restaurant_private.supplier_payment_manage(text,jsonb)'::regprocedure);
begin
 if strpos(src,$old$ if (select coalesce(sum((v->>'amount')::bigint),0) from jsonb_array_elements(old_alloc) v)<>ent.amount then raise exception '기존 지불 배분 금액을 확인해 주세요.';end if;$old$)=0
 or strpos(src,$old$(ent.request_data-'newPurchase'-'supplierEdit')$old$)=0 then raise exception 'Unexpected supplier payment editor.';end if;
 src:=replace(src,$old$ if (select coalesce(sum((v->>'amount')::bigint),0) from jsonb_array_elements(old_alloc) v)<>ent.amount then raise exception '기존 지불 배분 금액을 확인해 주세요.';end if;$old$,
 $new$ if (select coalesce(sum((v->>'amount')::bigint),0) from jsonb_array_elements(old_alloc) v)<>ent.amount
 and not (old_alloc='[]'::jsonb and coalesce(ent.request_data->>'allocation_pending','false')='true') then raise exception '기존 지불 배분 금액을 확인해 주세요.';end if;$new$);
 src:=replace(src,$old$(ent.request_data-'newPurchase'-'supplierEdit')$old$,$new$(ent.request_data-'newPurchase'-'supplierEdit'-'allocation_pending')$new$);
 execute src;
end $patch$;
