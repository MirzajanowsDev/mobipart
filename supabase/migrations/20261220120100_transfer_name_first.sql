create or replace function private.branch_transfer_product_match(p_org uuid,p_source uuid,p_item jsonb,p_products jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
declare product_id text; code text:=nullif(p_item->>'code',''); article text:=nullif(lower(btrim(p_item->>'article')),'');
 hits integer; option_ids jsonb;
begin
 -- Prefer exact names for ordinary transfers.
 if p_source is not null and nullif(btrim(p_item->>'name'),'') is not null then
  select count(*),min(p->>'id'),jsonb_agg(p->>'id' order by p->>'id')
  into hits,product_id,option_ids
  from jsonb_array_elements(p_products) p
  where not coalesce((p->>'archived')::boolean,false)
   and coalesce(p->>'unit','шт.')=coalesce(p_item->>'unit','шт.')
   and btrim(regexp_replace(lower(replace(p->>'name',chr(160),' ')),'[[:space:]]+',' ','g'))=
       btrim(regexp_replace(lower(replace(p_item->>'name',chr(160),' ')),'[[:space:]]+',' ','g'));
  if hits=1 then return jsonb_build_object('targetId',product_id); end if;
  if hits>1 then return jsonb_build_object('optionIds',option_ids); end if;
 end if;

 select p->>'id' into product_id from jsonb_array_elements(p_products) p where p->>'id'=p_item->>'productId';
 if product_id is not null then return jsonb_build_object('targetId',product_id); end if;

 if p_source is not null then
  select m.local_product_id into product_id from private.branch_transfer_product_matches m
  where m.org_id=p_org and m.source_org_id=p_source and m.source_product_id=p_item->>'productId'
   and exists(select 1 from jsonb_array_elements(p_products) p where p->>'id'=m.local_product_id
    and not coalesce((p->>'archived')::boolean,false)
    and coalesce(p->>'unit','шт.')=coalesce(p_item->>'unit','шт.'));
  if product_id is not null then return jsonb_build_object('targetId',product_id); end if;
 end if;

 with candidates as (
  select p,case when code is not null and p->>'code'=code then 1 else 2 end as priority
  from jsonb_array_elements(p_products) p
  where (code is not null and p->>'code'=code)
   or (article is not null and lower(btrim(p->>'article'))=article and (nullif(p->>'code','') is null or code is null))
 ), preferred as (
  select p from candidates where priority=(select min(priority) from candidates)
 )
 select count(*),min(p->>'id'),coalesce(jsonb_agg(p->>'id' order by
  (regexp_replace(lower(replace(p->>'name',chr(160),' ')),'[[:space:]]+',' ','g')=
   regexp_replace(lower(replace(p_item->>'name',chr(160),' ')),'[[:space:]]+',' ','g')) desc,p->>'name',p->>'id')
  filter(where not coalesce((p->>'archived')::boolean,false)
   and coalesce(p->>'unit','шт.')=coalesce(p_item->>'unit','шт.')),'[]'::jsonb)
 into hits,product_id,option_ids from preferred;
 if hits>1 then return jsonb_build_object('optionIds',option_ids); end if;
 if hits=1 and option_ids=jsonb_build_array(product_id) and exists(select 1 from jsonb_array_elements(p_products) p where p->>'id'=product_id and p->>'code'=code) then return jsonb_build_object('targetId',product_id); end if;
 if hits=1 then return jsonb_build_object('optionIds',option_ids); end if;
 return '{}'::jsonb;
end $$;
