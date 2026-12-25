-- Keep optional photos in the same atomic catalog import as products and categories.
do $$
declare
 definition text:=pg_get_functiondef('private.apply_store_command_before_catalog_prices(jsonb,jsonb,text,timestamptz,boolean)'::regprocedure);
 insert_marker text:=$key$ select coalesce(jsonb_agg(jsonb_build_object('id','import-'||md5(op||':'||position::text)$key$;
 aggregate_marker text:=$key$'unit','шт.','code','') order by position)$key$;
 photo_check text:=$check$
 if exists(select 1 from jsonb_array_elements(incoming) x where x ? 'photoUri') then
  if exists(
   select 1 from jsonb_array_elements(incoming) with ordinality x(value,position)
   cross join (select (private.store_member()).org_id::text as org) member
   where x.value ? 'photoUri' and (
    op !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    or
    x.value->>'photoUri' is distinct from 'storage://'||member.org||'/catalog-import/'||op||'/'||x.position::text||'.jpg'
    or not exists(select 1 from storage.objects o where o.bucket_id='product-photos' and o.name=substring(x.value->>'photoUri' from 11))
   )
  ) then raise exception 'INVALID_PHOTO'; end if;
 end if;
$check$;
begin
 if strpos(definition,insert_marker)=0 or strpos(definition,aggregate_marker)=0 then
  raise exception 'PRODUCT_IMPORT_PHOTO_MARKER_NOT_FOUND';
 end if;
 definition:=replace(definition,insert_marker,photo_check||insert_marker);
 definition:=replace(definition,aggregate_marker,
  $key$'unit','шт.','code','') || (case when value ? 'photoUri' then jsonb_build_object('photoUri',value->>'photoUri') else '{}'::jsonb end) order by position)$key$);
 execute definition;
end $$;
