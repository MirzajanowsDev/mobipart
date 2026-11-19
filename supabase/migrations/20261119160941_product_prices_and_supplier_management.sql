alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_catalog_prices;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare
 kind text:=c->>'type'; result jsonb; item jsonb; target text; position integer;
 supplier jsonb; name_value text; phone_value text; buyer_phone text;
 entries jsonb; updated_products jsonb;
begin
 if coalesce(s->'processed' ? op,false) then return s; end if;

 if kind in ('supplierUpdate','supplierArchive') then
  if not coalesce(is_admin,false) then raise exception 'ADMIN_REQUIRED'; end if;
  if op is null or length(op) not between 1 and 128 then raise exception 'INVALID_COMMAND'; end if;
  target:=c->>'supplierId';
  select value, ordinality::int-1 into supplier,position
   from jsonb_array_elements(coalesce(s->'suppliers','[]')) with ordinality
   where value->>'id'=target and not coalesce((value->>'archived')::boolean,false);
  if supplier is null then raise exception 'INVALID_SUPPLIER'; end if;
  if kind='supplierArchive' then
   if exists(select 1 from jsonb_array_elements(s->'debts') d where d->>'supplierId'=target and (d->>'paid')::bigint<(d->>'total')::bigint) then
    raise exception 'SUPPLIER_HAS_DEBT';
   end if;
   supplier:=supplier||jsonb_build_object('archived',true);
  else
   name_value:=btrim(coalesce(c->>'name',''));
   phone_value:=btrim(coalesce(c->>'phone',''));
   if length(name_value) not between 1 and 120 or length(phone_value)>80 then raise exception 'INVALID_SUPPLIER'; end if;
   if exists(select 1 from jsonb_array_elements(s->'suppliers') a where a->>'id'<>target and lower(a->>'name')=lower(name_value)) then raise exception 'SUPPLIER_EXISTS'; end if;
   supplier:=supplier||jsonb_build_object('name',name_value,'phone',phone_value);
  end if;
  return jsonb_set(jsonb_set(s,array['suppliers',position::text],supplier),'{processed}',coalesce(s->'processed','[]')||to_jsonb(op));
 end if;

 if kind='supplierReceipt' and exists(select 1 from jsonb_array_elements(coalesce(s->'suppliers','[]')) a
  where a->>'id'=c->>'supplierId' and coalesce((a->>'archived')::boolean,false))
 then raise exception 'INVALID_SUPPLIER'; end if;

 result:=private.apply_store_command_before_catalog_prices(s,c,op,stamp,is_admin);
 if kind='productImport' then
  entries:=(select jsonb_object_agg('import-'||md5(op||':'||ordinality::text),value)
   from jsonb_array_elements(c->'products') with ordinality);
 elsif kind in ('product','productUpdate') then
  item:=c->'product';
  if kind='productUpdate' then
   select jsonb_build_object('wholesalePrice',coalesce(value->'wholesalePrice','0'),'dealerPrice',coalesce(value->'dealerPrice','0'))||item
   into item from jsonb_array_elements(s->'products') where value->>'id'=item->>'id';
  end if;
  entries:=jsonb_build_object(item->>'id',item);
 elsif kind='supplierReceipt' then
  entries:=(select jsonb_object_agg(x->>'productId',x->'product')
   from jsonb_array_elements(c->'lines') x where jsonb_typeof(x->'product')='object');
 end if;
 if entries is not null then
  select jsonb_agg(p.value || case when e.value is null then '{}'::jsonb else
   jsonb_build_object(
    'wholesalePrice',private.crm_number(coalesce(e.value->'wholesalePrice',p.value->'wholesalePrice','0')),
    'dealerPrice',private.crm_number(coalesce(e.value->'dealerPrice',p.value->'dealerPrice','0'))
   ) || case when kind='productImport' then jsonb_build_object(
    'price',private.crm_number(coalesce(e.value->'price','0')),
    'cost',private.crm_number(coalesce(e.value->'cost','0'))
   ) else '{}'::jsonb end end order by p.ordinality)
  into updated_products
  from jsonb_array_elements(result->'products') with ordinality p
  left join jsonb_each(entries) e on e.key=p.value->>'id';
  result:=jsonb_set(result,'{products}',updated_products);
 end if;

 if kind in ('sale','saleUpdate') then
  target:=case when kind='saleUpdate' then c->>'saleId' else op end;
  select ordinality::int-1,value into position,item
   from jsonb_array_elements(result->'movements') with ordinality where value->>'id'=target;
  if position is not null then
   select value->>'phone' into buyer_phone from jsonb_array_elements(s->'contacts') where value->>'id'=item->>'contactId';
   if kind='saleUpdate' then
    select coalesce(value->>'customerPhone',buyer_phone) into buyer_phone from jsonb_array_elements(s->'movements')
     where value->>'id'=target and coalesce(value->>'contactId','')=coalesce(item->>'contactId','');
    if not found then
     select value->>'phone' into buyer_phone from jsonb_array_elements(s->'contacts') where value->>'id'=item->>'contactId';
    end if;
   end if;
   result:=jsonb_set(result,array['movements',position::text,'customerPhone'],to_jsonb(coalesce(buyer_phone,'')),true);
  end if;
 end if;
 return result;
end $$;

revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
 private.apply_store_command_before_catalog_prices(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
