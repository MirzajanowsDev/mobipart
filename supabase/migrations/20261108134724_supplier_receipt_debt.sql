alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_supplier_debt;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare
 result jsonb;
 receipt jsonb;
 position integer;
 paid bigint;
 remaining bigint;
 due date;
 debt_id text:=op||'-debt';
begin
 if c->>'type'='debtUpdate' and exists(
  select 1 from jsonb_array_elements(s->'debts') d
  where d->>'id'=c->>'debtId' and d ? 'supplierId'
 ) then raise exception 'INVALID_DEBT'; end if;
 if c->>'type' is distinct from 'supplierReceipt' or not (c ? 'paid')
    or coalesce(s->'processed' ? op,false) then
  return private.apply_store_command_before_supplier_debt(s,c,op,stamp,is_admin);
 end if;
 if not coalesce(is_admin,false) then raise exception 'ADMIN_REQUIRED'; end if;
 paid:=private.crm_number(c->'paid',100000000000);
 result:=private.apply_store_command_before_supplier_debt(s,c-'paid'-'due',op,stamp,is_admin);
 select value,ordinality::integer-1 into strict receipt,position
 from jsonb_array_elements(result->'movements') with ordinality x(value,ordinality)
 where value->>'id'=op and value->>'stockDocument'='supplierReceipt';
 remaining:=-(receipt->>'cash')::bigint-paid;
 if remaining<0 then raise exception 'INVALID_NUMBER'; end if;
 if remaining=0 then return result; end if;
 if coalesce(c->>'due','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'INVALID_DEBT'; end if;
 begin
  due:=(c->>'due')::date;
 exception when datetime_field_overflow or invalid_datetime_format then
  raise exception 'INVALID_DEBT';
 end;
 receipt:=receipt||jsonb_build_object('cash',-paid,'debtId',debt_id,'side','payable','amount',remaining);
 result:=jsonb_set(result,array['movements',position::text],receipt);
 return jsonb_set(result,'{debts}',coalesce(result->'debts','[]'::jsonb)||jsonb_build_array(jsonb_build_object(
  'id',debt_id,'supplierId',c->>'supplierId','contactId','','customerName',receipt->>'customerName','side','payable',
  'total',remaining,'paid',0,'due',due,'paused',false,'source','Приёмка от поставщика'
 )));
end $$;

revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
 private.apply_store_command_before_supplier_debt(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
