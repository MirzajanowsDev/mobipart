-- Exercise the authenticated write path and roll back all QA rows and history.
begin;
do $$
declare admin_id uuid; cashier_id uuid; org uuid; result jsonb; sale jsonb; d jsonb; cmd jsonb; saved jsonb;
begin
 select user_id,org_id into admin_id,org from public.memberships where role='OWNER' limit 1;
 select user_id into cashier_id from public.memberships where org_id=org and role not in ('OWNER','MANAGER') limit 1;
 if admin_id is null or cashier_id is null then raise exception 'TEST_REQUIRES_ADMIN_AND_USER';end if;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 perform public.execute_store_command('{"type":"product","product":{"id":"qa-selective-a","name":"QA selective a","code":"","category":"QA","price":10001,"cost":4000,"stock":3,"minimum":0,"unit":"шт."}}','qa-selective-product-a');
 perform public.execute_store_command('{"type":"product","product":{"id":"qa-selective-b","name":"QA selective b","code":"","category":"QA","price":10000,"cost":4000,"stock":2,"minimum":0,"unit":"шт."}}','qa-selective-product-b');
 perform set_config('request.jwt.claim.sub',cashier_id::text,true);
 result:=public.execute_store_command('{"type":"draftSave","kind":"receipt","cart":{"qa-selective-a":3,"qa-selective-b":1},"values":{"lineDiscount:qa-selective-a":"33.33","lineDiscount:qa-selective-b":"0","paid":"50"}}','qa-selective-draft');
 if not exists(select 1 from jsonb_array_elements(result#>'{payload,drafts}') draft where draft->>'id'='qa-selective-draft' and draft#>>'{values,lineDiscount:qa-selective-a}'='33.33') then raise exception 'FAIL discount draft';end if;
 cmd:='{"type":"sale","draftId":"qa-selective-draft","lines":[{"productId":"qa-selective-a","qty":3,"discountPercent":3333},{"productId":"qa-selective-b","qty":1,"discountPercent":0}],"paid":5000,"contactId":"","customerName":"QA selective","due":"2026-10-20","expectedTotal":30003}'::jsonb;
 result:=public.execute_store_command(cmd,'qa-selective-sale');
 result:=public.execute_store_command(cmd,'qa-selective-sale');
 select value into sale from jsonb_array_elements(result#>'{payload,movements}') where value->>'id'='qa-selective-sale';
 if sale->>'revenue'<>'30003' or sale#>>'{lines,0,cost}'<>'0' or not exists(select 1 from jsonb_array_elements(sale->'lines') l where l->>'productId'='qa-selective-a' and l->>'discount'='10000') then raise exception 'FAIL cashier sale context';end if;
 if (select count(*) from jsonb_array_elements(result#>'{payload,movements}') m where m->>'id'='qa-selective-sale')<>1 then raise exception 'FAIL idempotency';end if;
 select value into d from jsonb_array_elements(result#>'{payload,debts}') where value->>'id'='qa-selective-sale-debt';
 if d->>'total'<>'25003' then raise exception 'FAIL debt';end if;
 cmd:=jsonb_build_object('type','saleReturn','saleId','qa-selective-sale','expectedMovement',sale,'expectedDebt',d,'lines','[{"productId":"qa-selective-b","qty":1}]'::jsonb,'paymentMethod','cash');
 result:=public.execute_store_command(cmd,'qa-selective-return-b');
 select value into saved from jsonb_array_elements(result#>'{payload,movements}') where value->>'id'='qa-selective-return-b';
 if saved->>'revenue'<>'-10000' or saved->>'cash'<>'0' then raise exception 'FAIL cashier return amount';end if;
 select value into sale from jsonb_array_elements(result#>'{payload,movements}') where value->>'id'='qa-selective-sale';
 select value into d from jsonb_array_elements(result#>'{payload,debts}') where value->>'id'='qa-selective-sale-debt';
 result:=public.execute_store_command(jsonb_build_object('type','saleReturn','saleId','qa-selective-sale','expectedMovement',sale,'expectedDebt',d,'lines','[{"productId":"qa-selective-a","qty":3}]'::jsonb,'paymentMethod','cash'),'qa-selective-return-a');
 select value into saved from jsonb_array_elements(result#>'{payload,movements}') where value->>'id'='qa-selective-return-a';
 if saved->>'revenue'<>'-20003' or saved->>'cash'<>'-5000' then raise exception 'FAIL final refund';end if;
end $$;
rollback;
