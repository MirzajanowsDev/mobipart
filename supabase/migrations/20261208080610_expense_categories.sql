alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_expense_categories;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare
 categories jsonb := c->'categories';
begin
 if c->>'type' is distinct from 'expenseCategories' then
  return private.apply_store_command_before_expense_categories(s,c,op,stamp,is_admin);
 end if;

 if is_admin is not true then raise exception 'ADMIN_REQUIRED'; end if;
 if op is null or length(op) not between 1 and 128 then raise exception 'INVALID_COMMAND'; end if;
 if s->'processed' ? op then return s; end if;
 if coalesce(s->'expenseCategories','null'::jsonb) is distinct from c->'expected' then
  raise exception 'STALE_EXPENSE_CATEGORIES';
 end if;
 if jsonb_typeof(categories) is distinct from 'array' then raise exception 'INVALID_EXPENSE_CATEGORIES'; end if;
 if jsonb_array_length(categories)>100
    or exists (
     select 1 from jsonb_array_elements(categories) item(value)
     where jsonb_typeof(value)<>'string'
        or length(value#>>'{}') not between 1 and 100
        or btrim(value#>>'{}')<>value#>>'{}'
        or value#>>'{}' ~ '[[:cntrl:]]'
    )
    or exists (
     select 1 from jsonb_array_elements_text(categories) item(name)
     group by lower(name) having count(*)>1
    )
 then raise exception 'INVALID_EXPENSE_CATEGORIES'; end if;

 s:=jsonb_set(s,'{expenseCategories}',categories,true);
 return jsonb_set(s,'{processed}',coalesce(s->'processed','[]'::jsonb)||to_jsonb(op),true);
end
$$;

revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
 private.apply_store_command_before_expense_categories(jsonb,jsonb,text,timestamptz,boolean)
 from public,anon,authenticated;