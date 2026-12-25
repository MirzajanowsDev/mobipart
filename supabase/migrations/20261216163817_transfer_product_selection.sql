create table private.branch_transfer_product_matches (
 org_id uuid not null references public.organizations(id),
 source_org_id uuid not null,
 source_product_id text not null,
 local_product_id text not null,
 primary key (org_id,source_org_id,source_product_id)
);
alter table private.branch_transfer_product_matches enable row level security;
revoke all on table private.branch_transfer_product_matches from public,anon,authenticated;

create function private.branch_transfer_product_match(p_org uuid,p_source uuid,p_item jsonb,p_products jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
declare product_id text; code text:=nullif(p_item->>'code',''); article text:=nullif(lower(btrim(p_item->>'article')),'');
 hits integer; option_ids jsonb;
begin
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
 if hits=1 then return jsonb_build_object('targetId',product_id); end if;
 return '{}'::jsonb;
end $$;

create function public.branch_transfer_product_options(p_id text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare member public.memberships; incoming jsonb; products jsonb; peer uuid;
begin
 member:=private.store_member();
 if auth.uid() is null or member.role is null or member.role not in ('OWNER','MANAGER') then raise exception 'ADMIN_REQUIRED'; end if;
 peer:=private.branch_transfer_peer(member.org_id);
 if peer is null then raise exception 'TRANSFER_UNAVAILABLE'; end if;
 select t.body into incoming from private.branch_transfer_inbox t where t.id=p_id and t.org_id=member.org_id
  and t.accepted_at is null and t.cancelled_at is null and t.body->>'from'=peer::text;
 if incoming is null then raise exception 'TRANSFER_UNAVAILABLE'; end if;
 if incoming ? 'returnOf' then return '{}'::jsonb; end if;
 select s.payload->'products' into products from public.store_crm_snapshots s where s.org_id=member.org_id;
 return coalesce((select jsonb_object_agg(l->>'productId',private.branch_transfer_product_match(member.org_id,peer,l,products))
  from jsonb_array_elements(incoming->'lines') l),'{}'::jsonb);
end $$;

do $$
declare
 definition text:=replace(pg_get_functiondef('private.apply_store_command_before_receipt_products(jsonb,jsonb,text,timestamptz,boolean)'::regprocedure),chr(13)||chr(10),chr(10));
 declaration text:='kind text:=c->>''type''; result jsonb; item jsonb; product jsonb;';
 position_marker text:='positions:=private.branch_transfer_receiving_lines(incoming.body,member.org_id);';
 first_lookup text:='   select value into product from jsonb_array_elements(result->''products'') where value->>''id''=item->>''productId'';';
 before_create text:='   if product is null then'||chr(10)||'    product:=jsonb_build_object(''id'',item->>''productId''';
 lookup_start integer; lookup_length integer;
begin
 if strpos(definition,declaration)=0 or strpos(definition,position_marker)=0
  or strpos(definition,first_lookup)=0 or strpos(definition,before_create)=0 then
  raise exception 'TRANSFER_PRODUCT_MATCH_MARKER_NOT_FOUND';
 end if;
 definition:=replace(definition,declaration,declaration||' match_result jsonb; chosen_id text; existing_id text;');
 definition:=replace(definition,position_marker,position_marker||$guard$
  if c ? 'productMatches' then
   if incoming.body ? 'returnOf' or jsonb_typeof(c->'productMatches') is distinct from 'object' then
    raise exception 'INVALID_TRANSFER_PRODUCT_MATCH';
   end if;
   if exists(select 1 from jsonb_each(c->'productMatches') e where jsonb_typeof(e.value) is distinct from 'string'
    or not exists(select 1 from jsonb_array_elements(positions) p where p->>'productId'=e.key))
    or (select count(*)<>count(distinct e.value) from jsonb_each(c->'productMatches') e) then
    raise exception 'INVALID_TRANSFER_PRODUCT_MATCH';
   end if;
  end if;
$guard$);
 lookup_start:=strpos(definition,first_lookup);
 lookup_length:=strpos(definition,before_create)-lookup_start;
 if lookup_length<=0 then raise exception 'TRANSFER_PRODUCT_MATCH_MARKER_NOT_FOUND'; end if;
 definition:=overlay(definition placing $lookup$   match_result:=private.branch_transfer_product_match(member.org_id,
    case when incoming.body ? 'returnOf' then null else (incoming.body->>'from')::uuid end,item,result->'products');
   chosen_id:=c->'productMatches'->>(item->>'productId');
   existing_id:=match_result->>'targetId';
   if chosen_id is not null then
    if not coalesce(match_result->'optionIds' ? chosen_id,false)
     and existing_id is distinct from chosen_id then raise exception 'INVALID_TRANSFER_PRODUCT_MATCH'; end if;
    if exists(select 1 from jsonb_array_elements(lines) l where l->>'productId'=chosen_id) then
     raise exception 'INVALID_TRANSFER_PRODUCT_MATCH';
    end if;
    insert into private.branch_transfer_product_matches(org_id,source_org_id,source_product_id,local_product_id)
    values(member.org_id,(incoming.body->>'from')::uuid,item->>'productId',chosen_id)
    on conflict(org_id,source_org_id,source_product_id) do update set local_product_id=excluded.local_product_id;
    existing_id:=chosen_id;
   elsif match_result ? 'optionIds' then
    raise exception 'TRANSFER_PRODUCT_AMBIGUOUS';
   end if;
   select p into product from jsonb_array_elements(result->'products') p where p->>'id'=existing_id;
$lookup$ from lookup_start for lookup_length);
 execute definition;
end $$;

revoke all on function private.branch_transfer_product_match(uuid,uuid,jsonb,jsonb),public.branch_transfer_product_options(text) from public,anon,authenticated;
grant execute on function public.branch_transfer_product_options(text) to authenticated;
