alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_receipt_correction;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare
 receipt jsonb; product jsonb; debt jsonb; item jsonb; change record;
 receipt_index integer; product_index integer; debt_index integer;
 lines jsonb:='[]'; qty bigint; cost bigint; total bigint:=0;
 stock bigint; stock_value numeric; received numeric; paid bigint;
begin
 if c->>'type' is distinct from 'supplierReceiptUpdate' then
  return private.apply_store_command_before_receipt_correction(s,c,op,stamp,is_admin);
 end if;
 if not coalesce(is_admin,false) then raise exception 'ADMIN_REQUIRED'; end if;
 if coalesce(s->'processed' ? op,false) then return s; end if;
 select m,ordinality-1 into receipt,receipt_index
 from jsonb_array_elements(s->'movements') with ordinality as a(m,ordinality)
 where m->>'id'=c->>'receiptId' and m->>'stockDocument'='supplierReceipt'
 and not coalesce((m->>'voided')::boolean,false) and not coalesce((m->>'documentHidden')::boolean,false);
 if receipt is null or receipt is distinct from c->'expectedReceipt' then raise exception 'RECEIPT_CHANGED'; end if;
 if jsonb_typeof(c->'lines') is distinct from 'array' then raise exception 'INVALID_QUANTITY'; end if;
 if jsonb_array_length(c->'lines') not between 1 and 100 then raise exception 'INVALID_QUANTITY'; end if;
 for item in select value from jsonb_array_elements(c->'lines') loop
  qty:=private.crm_number(item->'qty',1000000);
  cost:=private.crm_number(item->'cost',100000000000);
  if qty<1 or qty is null or cost is null then raise exception 'INVALID_QUANTITY'; end if;
  select p into product from jsonb_array_elements(s->'products') p
  where p->>'id'=item->>'productId' and not coalesce((p->>'archived')::boolean,false);
  if product is null then raise exception 'PRODUCT_NOT_FOUND'; end if;
  if exists(select 1 from jsonb_array_elements(lines) l where l->>'productId'=item->>'productId')
   then raise exception 'RECEIPT_DUPLICATE_PRODUCT'; end if;
  total:=total+qty*cost;
  if total>100000000000 then raise exception 'INVALID_NUMBER'; end if;
  lines:=lines||jsonb_build_array(jsonb_build_object('productId',product->>'id','name',product->>'name',
   'qty',qty,'price',cost,'cost',cost,'unit',coalesce(product->>'unit','шт.')));
 end loop;

 for change in
  select l->>'productId' as id,sum(sign*(l->>'qty')::bigint) as quantity,
   sum(sign*(l->>'qty')::bigint*(l->>'cost')::bigint) as value
  from (select value as l,-1 as sign from jsonb_array_elements(receipt->'lines')
        union all select value,1 from jsonb_array_elements(lines)) x
  group by l->>'productId'
  having sum(sign*(l->>'qty')::bigint)<>0 or sum(sign*(l->>'qty')::bigint*(l->>'cost')::bigint)<>0
 loop
  select p,ordinality-1 into product,product_index
  from jsonb_array_elements(s->'products') with ordinality a(p,ordinality) where p->>'id'=change.id;
  if product is null then raise exception 'PRODUCT_NOT_FOUND'; end if;
  stock:=(product->>'stock')::bigint+change.quantity;
  if stock<0 then raise exception 'RECEIPT_INSUFFICIENT_STOCK'; end if;
  if exists(select 1 from jsonb_array_elements(s->'movements') with ordinality a(m,position)
   cross join lateral jsonb_array_elements(coalesce(m->'lines','[]')) l
   where position>receipt_index+1 and l->>'productId'=change.id)
   then raise exception 'RECEIPT_LATER_MOVEMENTS'; end if;
  stock_value:=(product->>'stock')::numeric*(product->>'cost')::numeric+change.value;
  if stock>0 and stock_value<0 then raise exception 'RECEIPT_COST_CONFLICT'; end if;
  received:=(product->>'receivedCost')::numeric+change.value;
  if received<0 or received>9007199254740991 then raise exception 'RECEIPT_COST_CONFLICT'; end if;
  product:=product||jsonb_build_object('stock',stock,'cost',case when stock>0 then round(stock_value/stock)
   else (product->>'cost')::numeric end);
  if received is not null then product:=product||jsonb_build_object('receivedCost',received); end if;
  s:=jsonb_set(s,array['products',product_index::text],product);
 end loop;

 if nullif(receipt->>'debtId','') is not null then
  select d,ordinality-1 into debt,debt_index from jsonb_array_elements(s->'debts') with ordinality a(d,ordinality)
  where d->>'id'=receipt->>'debtId' and d ? 'supplierId';
  paid:=-(receipt->>'cash')::bigint;
  if debt is null or total<paid+(debt->>'paid')::bigint then raise exception 'RECEIPT_BELOW_PAID'; end if;
  s:=jsonb_set(s,array['debts',debt_index::text,'total'],to_jsonb(total-paid));
  receipt:=receipt||jsonb_build_object('amount',total-paid);
 else
  receipt:=receipt||jsonb_build_object('cash',-total);
 end if;
 receipt:=receipt||jsonb_build_object('lines',lines,'receiptCorrectedAt',stamp);
 s:=jsonb_set(s,array['movements',receipt_index::text],receipt);
 return jsonb_set(s,'{processed}',coalesce(s->'processed','[]')||to_jsonb(op));
end $$;

revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
 private.apply_store_command_before_receipt_correction(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
