alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
  rename to apply_store_command_before_required_customer;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path = '' as $$
declare
  kind text := c->>'type';
  sale jsonb;
  contact_id text;
  customer text;
begin
  if kind in ('sale','saleUpdate') and not coalesce(s->'processed' ? op,false) then
    sale := case when kind='saleUpdate' then c->'sale' else c end;
    if sale->>'type' is distinct from 'sale' then raise exception 'INVALID_COMMAND'; end if;
    contact_id := coalesce(sale->>'contactId','');

    if contact_id<>'' then
      select item->>'name' into customer
        from jsonb_array_elements(s->'contacts') as contacts(item)
        where item->>'id'=contact_id and item->'archived' is distinct from 'true'::jsonb;
      if not found then raise exception 'CONTACT_NOT_FOUND'; end if;
    elsif jsonb_typeof(sale->'customerName')='string' then
      customer := sale->>'customerName';
    end if;

    customer := regexp_replace(coalesce(customer,''),'^[[:space:]  ]+|[[:space:]  ]+$','','g');
    if customer='' then raise exception 'CONTACT_REQUIRED'; end if;
    sale := jsonb_set(sale,'{customerName}',to_jsonb(customer),true);
    c := case when kind='saleUpdate' then jsonb_set(c,'{sale}',sale) else sale end;
  end if;
  return private.apply_store_command_before_required_customer(s,c,op,stamp,is_admin);
end;
$$;

revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
  private.apply_store_command_before_required_customer(jsonb,jsonb,text,timestamptz,boolean)
  from public, anon, authenticated;
