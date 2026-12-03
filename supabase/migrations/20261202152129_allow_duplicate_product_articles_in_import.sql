-- Each valid import row has a distinct ID derived from its position in the operation.
CREATE OR REPLACE FUNCTION private.apply_store_command_before_catalog_prices(s jsonb, c jsonb, op text, stamp timestamp with time zone, is_admin boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare incoming jsonb:=c->'products'; cats jsonb:=c->'categories'; expected jsonb:=coalesce(c->'expectedCategories','null'::jsonb); additions jsonb;
begin
 if c->>'type' is distinct from 'productImport' then return private.apply_store_command_before_product_import(s,c,op,stamp,is_admin); end if;
 if not coalesce(is_admin,false) then raise exception 'ADMIN_REQUIRED'; end if;
 if op is null or length(op) not between 1 and 128 then raise exception 'INVALID_COMMAND'; end if;
 if coalesce(s->'processed' ? op,false) then return s; end if;
 if coalesce(s->'catalogCategories','null'::jsonb) is distinct from expected then raise exception 'STALE_CATEGORIES'; end if;
 if jsonb_typeof(incoming) is distinct from 'array' or jsonb_typeof(cats) is distinct from 'array' then raise exception 'INVALID_PRODUCT'; end if;
 if jsonb_array_length(incoming) not between 1 and 2000 or jsonb_array_length(cats)>100 then raise exception 'INVALID_PRODUCT'; end if;
 if exists(select 1 from jsonb_array_elements(cats) x where jsonb_typeof(x)<>'object' or jsonb_typeof(x->'id') is distinct from 'string' or length(x->>'id') not between 1 and 100 or jsonb_typeof(x->'name') is distinct from 'string' or length(btrim(x->>'name')) not between 1 and 100 or jsonb_typeof(x->'words') is distinct from 'array') then raise exception 'INVALID_CATEGORIES'; end if;
 if exists(select 1 from jsonb_array_elements(cats) x where jsonb_array_length(x->'words')>30 or exists(select 1 from jsonb_array_elements(x->'words') w where jsonb_typeof(w)<>'string' or length(w#>>'{}')>100)) or exists(select 1 from jsonb_array_elements(cats) x group by x->>'id' having count(*)>1) or exists(select 1 from jsonb_array_elements(cats) x group by lower(btrim(x->>'name')) having count(*)>1) then raise exception 'INVALID_CATEGORIES'; end if;
 if expected<>'null'::jsonb and exists(select 1 from jsonb_array_elements(expected) x where not cats @> jsonb_build_array(x)) then raise exception 'INVALID_CATEGORIES'; end if;
 if exists(select 1 from jsonb_array_elements(incoming) x where jsonb_typeof(x)<>'object' or jsonb_typeof(x->'name') is distinct from 'string' or length(btrim(x->>'name')) not between 1 and 120 or jsonb_typeof(x->'article') is distinct from 'string' or length(btrim(x->>'article'))>100 or jsonb_typeof(x->'category') is distinct from 'string' or length(btrim(x->>'category')) not between 1 and 100 or jsonb_typeof(x->'stock') is distinct from 'number' or (x->>'stock') !~ '^[0-9]{1,7}$') then raise exception 'INVALID_PRODUCT'; end if;
 if exists(select 1 from jsonb_array_elements(incoming) x where (x->>'stock')::numeric>1000000) then raise exception 'INVALID_PRODUCT'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id','import-'||md5(op||':'||position::text),'name',btrim(value->>'name'),'article',btrim(value->>'article'),'category',btrim(value->>'category'),'stock',(value->>'stock')::int,'price',0,'cost',0,'minimum',3,'unit','шт.','code','') order by position),'[]'::jsonb) into additions from jsonb_array_elements(incoming) with ordinality x(value,position);
 s:=jsonb_set(s,'{products}',coalesce(s->'products','[]'::jsonb)||additions,true);
 s:=jsonb_set(s,'{catalogCategories}',cats,true);
 return jsonb_set(s,'{processed}',coalesce(s->'processed','[]'::jsonb)||to_jsonb(op),true);
end $function$;
