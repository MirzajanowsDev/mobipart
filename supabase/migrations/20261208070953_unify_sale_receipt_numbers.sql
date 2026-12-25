-- Keep numbers on issued documents. The legacy trigger assigned a separate
-- ДЛ number on each snapshot write, including after a payment or restore.
drop trigger number_debt_sales on public.store_crm_snapshots;

alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
  rename to apply_store_command_before_unified_sale_numbers;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path = '' as $$
declare
  result jsonb;
  position bigint;
  debt_position bigint;
  sequence bigint;
  number text;
  debt_id text;
begin
  result := private.apply_store_command_before_unified_sale_numbers(s,c,op,stamp,is_admin);
  if c->>'type' is distinct from 'sale' or s->'processed' ? op then return result; end if;

  select ordinality-1,item->>'debtId' into position,debt_id
    from jsonb_array_elements(result->'movements') with ordinality as sale(item,ordinality)
    where item->>'kind'='sale' and item->>'id'=op;
  if position is null then return result; end if;

  -- The command endpoint holds the branch lock when issuing a number.
  select coalesce(max(case when item->>'documentNumber' ~ '^ПР-[0-9]{1,15}$'
                           then substring(item->>'documentNumber' from 4)::bigint end),0)+1 into sequence
    from jsonb_array_elements(s->'movements') as sale(item)
    where item->>'kind'='sale';
  number := 'ПР-'||lpad(sequence::text,greatest(6,length(sequence::text)),'0');
  result := jsonb_set(result,array['movements',position::text,'documentNumber'],to_jsonb(number));

  if debt_id is not null then
    select ordinality-1 into debt_position
      from jsonb_array_elements(result->'debts') with ordinality as debt(item,ordinality)
      where item->>'id'=debt_id;
    if debt_position is not null then
      result := jsonb_set(result,array['debts',debt_position::text,'source'],to_jsonb(number));
    end if;
  end if;
  return result;
end;
$$;

revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
  private.apply_store_command_before_unified_sale_numbers(jsonb,jsonb,text,timestamptz,boolean)
  from public, anon, authenticated;
