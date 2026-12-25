alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_kara_transfer_cost;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare result jsonb; existing_cost record;
begin
 result:=private.apply_store_command_before_kara_transfer_cost(s,c,op,stamp,is_admin);
 if c->>'type' is distinct from 'branchTransferAccept' or coalesce(s->'processed' ? op,false) then
  return result;
 end if;
 if (private.store_member()).org_id is distinct from 'ff283a62-e04d-4832-8388-3a97bb69c009'::uuid then
  return result;
 end if;

 -- Receipt lines retain their accounting values. Restore only the catalog cost
 -- of existing products matched by the transfer acceptance.
 for existing_cost in
  with received as (
   select distinct line->>'productId' as id
   from jsonb_array_elements(result->'movements') m
   cross join lateral jsonb_array_elements(m->'lines') line
   where m->>'id'=op and m->>'stockDocument'='branchTransferAccept'
  )
  select p.position-1 as position,original.value->'cost' as cost
  from jsonb_array_elements(result->'products') with ordinality p(value,position)
  join received on received.id=p.value->>'id'
  join jsonb_array_elements(s->'products') original on original.value->>'id'=received.id
  where original.value ? 'cost' and p.value->'cost' is distinct from original.value->'cost'
 loop
  result:=jsonb_set(result,array['products',existing_cost.position::text,'cost'],existing_cost.cost);
 end loop;
 return result;
end $$;

revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
 private.apply_store_command_before_kara_transfer_cost(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
