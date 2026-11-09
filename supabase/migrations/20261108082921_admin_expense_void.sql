alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_expense_void;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare expense jsonb; position integer;
begin
 if c->>'type' is distinct from 'expenseVoid' then
  return private.apply_store_command_before_expense_void(s,c,op,stamp,is_admin);
 end if;
 if not coalesce(is_admin,false) then raise exception 'ADMIN_REQUIRED'; end if;
 if op is null or length(op) not between 1 and 128 then raise exception 'INVALID_COMMAND'; end if;
 if coalesce(s->'processed' ? op,false) then return s; end if;
 select value,ordinality::integer-1 into expense,position
 from jsonb_array_elements(s->'movements') with ordinality x(value,ordinality)
 where value->>'id'=c->>'expenseId' and value->>'kind'='expense' and not coalesce((value->>'voided')::boolean,false);
 if expense is null then raise exception 'EXPENSE_NOT_FOUND'; end if;
 if expense is distinct from c->'expectedMovement' then raise exception 'STALE_STATE'; end if;
 s:=jsonb_set(s-'activity',array['movements',position::text],expense||jsonb_build_object('voided',true,'voidedAt',stamp));
 return jsonb_set(s,'{processed}',coalesce(s->'processed','[]'::jsonb)||to_jsonb(op));
end $$;
revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
 private.apply_store_command_before_expense_void(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
