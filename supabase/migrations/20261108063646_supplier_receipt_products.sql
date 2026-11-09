alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_receipt_products;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare
 item jsonb;
 product jsonb;
 product_id text;
begin
 if c->>'type'='supplierReceipt' and is_admin and not coalesce(s->'processed' ? op,false) then
  if jsonb_typeof(c->'lines') is distinct from 'array' or jsonb_array_length(c->'lines') not between 1 and 100 then
   raise exception 'INVALID_QUANTITY';
  end if;
  for item in select value from jsonb_array_elements(c->'lines') where value ? 'product' loop
   product:=item->'product';
   product_id:=item->>'productId';
   if jsonb_typeof(product) is distinct from 'object' or product_id is null
    or product_id is distinct from product->>'id'
    or product_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'INVALID_COMMAND';
   end if;
   s:=private.apply_store_command_before_receipt_products(s,jsonb_build_object(
    'type','product','product',jsonb_build_object(
     'id',product_id,'name',product->'name','code',product->'code','article',product->'article',
     'category',product->'category','price',product->'price','cost',item->'cost',
     'stock',0,'minimum',product->'minimum','unit',product->'unit','photoUri',product->'photoUri'
    )
   ),op||'-product-'||product_id,stamp,true);
  end loop;
 end if;
 return private.apply_store_command_before_receipt_products(s,c,op,stamp,is_admin);
end $$;

revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
 private.apply_store_command_before_receipt_products(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
