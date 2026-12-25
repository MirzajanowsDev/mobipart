alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
  rename to apply_store_command_before_debt_void_permissions;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path = '' as $$
declare kind text := c->>'type';
begin
  if is_admin is not true then
    if kind in ('debtVoid','paymentVoid') then
      raise exception 'ADMIN_REQUIRED';
    end if;

    -- Older clients may still send saleVoid from their debt history.
    if kind = 'saleVoid' and exists (
      select 1 from jsonb_array_elements(s->'movements') as movements(sale)
      where sale->>'kind' = 'sale' and sale->>'id' = c->>'saleId'
        and (
          nullif(sale->>'debtId','') is not null
          or starts_with(sale->>'documentNumber','ДЛ-')
          or (sale->>'cash')::numeric < (sale->>'revenue')::numeric
        )
    ) then
      raise exception 'ADMIN_REQUIRED';
    end if;
  end if;

  return private.apply_store_command_before_debt_void_permissions(s,c,op,stamp,is_admin);
end;
$$;

revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
  private.apply_store_command_before_debt_void_permissions(jsonb,jsonb,text,timestamptz,boolean)
  from public, anon, authenticated;
