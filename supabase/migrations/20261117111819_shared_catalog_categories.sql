alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean) rename to apply_store_command_before_catalog_categories;
create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare categories jsonb:=c->'categories'; previous jsonb:=c->'previous'; expected jsonb:=coalesce(c->'expected','null'::jsonb); products jsonb;
begin
 if c->>'type' is distinct from 'catalogCategories' then return private.apply_store_command_before_catalog_categories(s,c,op,stamp,is_admin); end if;
 if not is_admin then raise exception 'ADMIN_REQUIRED'; end if;
 if op is null or length(op) not between 1 and 128 then raise exception 'INVALID_COMMAND'; end if;
 if s->'processed' ? op then return s; end if;
 if jsonb_typeof(categories) is distinct from 'array' or jsonb_typeof(previous) is distinct from 'array' then raise exception 'INVALID_CATEGORIES'; end if;
 if jsonb_array_length(categories)>100 or jsonb_array_length(previous)>100 then raise exception 'INVALID_CATEGORIES'; end if;
 if coalesce(s->'catalogCategories','null'::jsonb) is distinct from expected or (expected<>'null'::jsonb and expected is distinct from previous) then raise exception 'STALE_CATEGORIES'; end if;
 if exists(select 1 from jsonb_array_elements(categories || previous) x where jsonb_typeof(x)<>'object' or jsonb_typeof(x->'id') is distinct from 'string' or length(x->>'id') not between 1 and 100 or jsonb_typeof(x->'name') is distinct from 'string' or length(btrim(x->>'name')) not between 1 and 100 or jsonb_typeof(x->'words') is distinct from 'array') then raise exception 'INVALID_CATEGORIES'; end if;
 if exists(select 1 from jsonb_array_elements(categories || previous) x where jsonb_array_length(x->'words')>30 or exists(select 1 from jsonb_array_elements(x->'words') w where jsonb_typeof(w)<>'string' or length(w#>>'{}')>100)) then raise exception 'INVALID_CATEGORIES'; end if;
 if exists(select 1 from jsonb_array_elements(categories) x group by x->>'id' having count(*)>1) or exists(select 1 from jsonb_array_elements(categories) x group by lower(btrim(x->>'name')) having count(*)>1) then raise exception 'INVALID_CATEGORIES'; end if;
 select coalesce(jsonb_agg(case when old.value is null then p.value else jsonb_set(p.value,'{category}',to_jsonb(coalesce(new.value->>'name','Прочее')),true) end order by p.n),'[]'::jsonb)
 into products from jsonb_array_elements(coalesce(s->'products','[]'::jsonb)) with ordinality p(value,n)
 left join lateral (select value from jsonb_array_elements(previous) where lower(btrim(value->>'name'))=lower(btrim(p.value->>'category')) limit 1) old on true
 left join lateral (select value from jsonb_array_elements(categories) where value->>'id'=old.value->>'id' limit 1) new on true;
 s:=jsonb_set(s,'{products}',products,true);
 s:=jsonb_set(s,'{catalogCategories}',categories,true);
 return jsonb_set(s,'{processed}',coalesce(s->'processed','[]'::jsonb)||to_jsonb(op),true);
end $$;
revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean), private.apply_store_command_before_catalog_categories(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
