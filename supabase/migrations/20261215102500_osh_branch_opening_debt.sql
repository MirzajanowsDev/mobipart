alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_branch_opening_debt;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare amount bigint; note text; result jsonb; idx integer;
begin
 if c->>'type' is distinct from 'branchDebtOpening' then
  return private.apply_store_command_before_branch_opening_debt(s,c,op,stamp,is_admin);
 end if;
 if is_admin is not true or (private.store_member()).org_id is distinct from '815acd79-6c54-498a-b394-f9aa9bdbc67a'::uuid then
  raise exception 'ADMIN_REQUIRED';
 end if;
 if coalesce(s->'processed' ? op,false) then return s; end if;
 if op is null or length(op) not between 1 and 128
  or jsonb_typeof(c->'amount') is distinct from 'number'
  or (c ? 'note' and jsonb_typeof(c->'note') is distinct from 'string') then raise exception 'INVALID_BRANCH_OPENING_DEBT'; end if;
 amount:=private.crm_number(c->'amount',99999999999);
 note:=btrim(coalesce(c->>'note',''));
 if amount<=0 or length(note)>200 then raise exception 'INVALID_BRANCH_OPENING_DEBT'; end if;

 result:=private.open_branch_goods_debt(s,op,stamp,'ff283a62-e04d-4832-8388-3a97bb69c009'::uuid,
  'payable',amount,'Начальный долг перед Кара-Суу');
 idx:=jsonb_array_length(result->'movements')-1;
 if note<>'' then result:=jsonb_set(result,array['movements',idx::text,'paymentNote'],to_jsonb(note),true); end if;
 return jsonb_set(result,'{processed}',coalesce(result->'processed','[]'::jsonb)||to_jsonb(op));
end $$;

revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
 private.apply_store_command_before_branch_opening_debt(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
