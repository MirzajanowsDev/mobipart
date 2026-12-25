alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_osh_receipt_prices;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare
 edits jsonb:=c->'catalogPrices';
 incoming jsonb;
 received jsonb;
 result jsonb;
 overrides jsonb;
 products jsonb;
begin
 if c->>'type' is distinct from 'branchTransferAccept' or not (c ? 'catalogPrices') or coalesce(s->'processed' ? op,false) then
  return private.apply_store_command_before_osh_receipt_prices(s,c,op,stamp,is_admin);
 end if;
 if is_admin is not true then raise exception 'ADMIN_REQUIRED'; end if;
 if (private.store_member()).org_id<>'815acd79-6c54-498a-b394-f9aa9bdbc67a'::uuid then
  raise exception 'INVALID_TRANSFER_CATALOG_PRICE';
 end if;
 if jsonb_typeof(edits) is distinct from 'array' or jsonb_array_length(edits) not between 1 and 100 then
  raise exception 'INVALID_TRANSFER_CATALOG_PRICE';
 end if;
 if exists(select 1 from jsonb_array_elements(edits) e
  where jsonb_typeof(e) is distinct from 'object' or jsonb_typeof(e->'productId') is distinct from 'string'
   or not (e ? 'price' or e ? 'dealerPrice')
   or (e ? 'price' and jsonb_typeof(e->'price') is distinct from 'number')
   or (e ? 'dealerPrice' and jsonb_typeof(e->'dealerPrice') is distinct from 'number'))
 or (select count(*)<>count(distinct e->>'productId') from jsonb_array_elements(edits) e) then
  raise exception 'INVALID_TRANSFER_CATALOG_PRICE';
 end if;

 result:=private.apply_store_command_before_osh_receipt_prices(s,c-'catalogPrices',op,stamp,is_admin);
 select body->'lines' into strict incoming from private.branch_transfer_inbox
  where id=c->>'transferId' and org_id='815acd79-6c54-498a-b394-f9aa9bdbc67a'::uuid;
 select m.value->'lines' into strict received from jsonb_array_elements(result->'movements') m(value)
  where m.value->>'id'=op and m.value->>'stockDocument'='branchTransferAccept';

 select jsonb_object_agg(r.line->>'productId',jsonb_strip_nulls(jsonb_build_object(
  'price',case when e ? 'price' then private.crm_number(e->'price',99999999999) end,
  'dealerPrice',case when e ? 'dealerPrice' then private.crm_number(e->'dealerPrice',99999999999) end)))
 into overrides
 from jsonb_array_elements(incoming) with ordinality i(line,position)
 join jsonb_array_elements(received) with ordinality r(line,position) using(position)
 join jsonb_array_elements(edits) e on e->>'productId'=i.line->>'productId';

 if overrides is null or (select count(*) from jsonb_object_keys(overrides))<>jsonb_array_length(edits) then
  raise exception 'INVALID_TRANSFER_CATALOG_PRICE';
 end if;
 select jsonb_agg(p.value||coalesce(overrides->(p.value->>'id'),'{}'::jsonb) order by p.ordinality)
 into products from jsonb_array_elements(result->'products') with ordinality p;
 return jsonb_set(result,'{products}',products);
end $$;

revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
 private.apply_store_command_before_osh_receipt_prices(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
