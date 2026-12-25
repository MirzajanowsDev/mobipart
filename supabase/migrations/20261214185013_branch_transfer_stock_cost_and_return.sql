create index branch_transfer_outbox_origin
 on private.branch_transfer_outbox (org_id,(body->>'returnOf')) where cancelled_at is null and body ? 'returnOf';

-- Both price and availability come from the accepted document and the current store state.
create function private.branch_transfer_return_options(s jsonb, branch uuid, original_id text) returns jsonb
language sql stable set search_path='' as $$
 with source as (
  select t.body,m.value->'lines' as received_lines
  from private.branch_transfer_inbox t
  cross join lateral jsonb_array_elements(s->'movements') m(value)
  where branch='815acd79-6c54-498a-b394-f9aa9bdbc67a'::uuid and t.org_id=branch and t.id=original_id
   and t.accepted_at is not null and t.cancelled_at is null
   and t.body->>'from'=private.branch_transfer_peer(branch)::text
   and m.value->>'stockDocument'='branchTransferAccept'
   and m.value->>'documentNumber'=t.body->>'number'
   and (m.value->>'at')::timestamptz=t.accepted_at
 ), reserved as (
  select l.value->>'originalProductId' as product_id,sum((l.value->>'qty')::bigint) as qty
  from private.branch_transfer_outbox t
  cross join lateral jsonb_array_elements(t.body->'lines') l(value)
  where t.org_id=branch and t.cancelled_at is null and t.body ? 'returnOf' and t.body->>'returnOf'=original_id
  group by 1
 ), eligible as (
  select sent.ordinality, p.value->>'id' as "productId",sent.line->>'productId' as "originalProductId",
   p.value->>'name' as name, received.line->>'unit' as unit,
   sent.line->'transferUnitPrice' as "transferUnitPrice",sent.line->>'transferPriceTier' as "transferPriceTier",
   least((p.value->>'stock')::bigint,(sent.line->>'qty')::bigint-coalesce(r.qty,0)) as "maxQty"
  from source
  cross join lateral jsonb_array_elements(source.body->'lines') with ordinality sent(line,ordinality)
  join lateral jsonb_array_elements(source.received_lines) with ordinality received(line,ordinality) using(ordinality)
  join lateral jsonb_array_elements(s->'products') p(value) on p.value->>'id'=received.line->>'productId'
  left join reserved r on r.product_id=sent.line->>'productId'
  where not coalesce((p.value->>'archived')::boolean,false)
   and jsonb_typeof(sent.line->'transferUnitPrice')='number'
   and sent.line->>'transferPriceTier' in ('wholesale','dealer','cost')
 )
 select coalesce(jsonb_agg(to_jsonb(eligible)-'ordinality' order by ordinality)
  filter (where "maxQty">0),'[]'::jsonb) from eligible
$$;

create function public.branch_transfer_return_options(p_id text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare member public.memberships;
begin
 member:=private.store_member();
 if member.role not in ('OWNER','MANAGER') then raise exception 'ADMIN_REQUIRED'; end if;
 return private.branch_transfer_return_options(
  (select payload from public.store_crm_snapshots where org_id=member.org_id),member.org_id,p_id);
end $$;
revoke all on function public.branch_transfer_return_options(text) from public,anon,authenticated;
grant execute on function public.branch_transfer_return_options(text) to authenticated;

create function private.branch_transfer_receiving_lines(p_body jsonb, branch uuid) returns jsonb
language plpgsql stable set search_path='' as $$
declare original jsonb; lines jsonb;
begin
 if branch='815acd79-6c54-498a-b394-f9aa9bdbc67a'::uuid then
  select jsonb_agg(case when jsonb_typeof(l.value->'transferUnitPrice')='number'
   then jsonb_set(l.value-'dealerPrice','{cost}',l.value->'transferUnitPrice') else l.value-'dealerPrice' end order by ordinality)
  into lines from jsonb_array_elements(p_body->'lines') with ordinality l;
  return lines;
 end if;
 if not (p_body ? 'returnOf') then return p_body->'lines'; end if;

 select t.body into original from private.branch_transfer_outbox t
 where t.id=p_body->>'returnOf' and t.org_id=branch and t.cancelled_at is null
  and t.body->>'to'=p_body->>'from';
 if original is null then raise exception 'TRANSFER_RETURN_UNAVAILABLE'; end if;
 select jsonb_agg(src.line||jsonb_build_object('qty',l.value->'qty') order by l.ordinality)
 into lines
 from jsonb_array_elements(p_body->'lines') with ordinality l
 join lateral jsonb_array_elements(original->'lines') src(line)
  on src.line->>'productId'=l.value->>'originalProductId'
  and src.line->'transferUnitPrice'=l.value->'transferUnitPrice'
  and src.line->>'transferPriceTier'=l.value->>'transferPriceTier'
  and (l.value->>'qty')::numeric between 1 and (src.line->>'qty')::numeric;
 if jsonb_array_length(lines) is distinct from jsonb_array_length(p_body->'lines') then
  raise exception 'TRANSFER_RETURN_UNAVAILABLE';
 end if;
 return lines;
end $$;

-- Reuse the existing receipt for matching/creating products, receivedCost and stock limits.
do $$
declare
 definition text:=pg_get_functiondef('private.apply_store_command_before_receipt_products(jsonb,jsonb,text,timestamptz,boolean)'::regprocedure);
 positions text:=$key$positions:=incoming.body->'lines';$key$;
 new_product text:=$key$'category',item->>'category','price',item->'salePrice','cost',item->'cost'$key$;
begin
 if strpos(definition,positions)=0 or strpos(definition,new_product)=0 then
  raise exception 'TRANSFER_RECEIVING_LINES_NOT_FOUND';
 end if;
 definition:=replace(definition,positions,'positions:=private.branch_transfer_receiving_lines(incoming.body,member.org_id);');
 definition:=replace(definition,new_product,new_product||$key$,'dealerPrice',coalesce(item->'dealerPrice','0'::jsonb)$key$);
 execute definition;
end $$;

alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_transfer_stock_cost;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare
 kind text:=c->>'type';
 branch uuid;
 return_id text;
 return_number text;
 options jsonb;
 request_line jsonb;
 option_line jsonb;
 qty bigint;
 lines jsonb:='[]';
 forwarded_lines jsonb;
 transfer_body jsonb;
 result jsonb;
 movement_index int;
 product_row record;
begin
 if kind is null or kind not in ('branchTransferSend','branchTransferAccept') or coalesce(s->'processed' ? op,false) then
  return private.apply_store_command_before_transfer_stock_cost(s,c,op,stamp,is_admin);
 end if;
 if is_admin is not true then raise exception 'ADMIN_REQUIRED'; end if;
 branch:=(private.store_member()).org_id;

 if kind='branchTransferSend' and c ? 'returnOf' then
  if jsonb_typeof(c->'returnOf')<>'string' then raise exception 'TRANSFER_RETURN_UNAVAILABLE'; end if;
  return_id:=c->>'returnOf';
  select t.body->>'number' into return_number from private.branch_transfer_inbox t
  where t.id=return_id and t.org_id=branch and t.accepted_at is not null and t.cancelled_at is null
  for update;
  options:=private.branch_transfer_return_options(s,branch,return_id);
  if return_number is null or options='[]'::jsonb or jsonb_typeof(c->'lines') is distinct from 'array'
    or jsonb_array_length(c->'lines') not between 1 and 100 then raise exception 'TRANSFER_RETURN_UNAVAILABLE'; end if;

  for request_line in select value from jsonb_array_elements(c->'lines') loop
   qty:=private.crm_number(request_line->'qty',1000000);
   select value into option_line from jsonb_array_elements(options) where value->>'productId'=request_line->>'productId';
   if option_line is null or qty<=0 or qty>(option_line->>'maxQty')::bigint then
    raise exception 'TRANSFER_RETURN_UNAVAILABLE';
   end if;
   lines:=lines||jsonb_build_array(jsonb_build_object('productId',option_line->>'productId','qty',qty,
    'transferUnitPrice',option_line->'transferUnitPrice','transferPriceTier',option_line->>'transferPriceTier'));
  end loop;
  c:=jsonb_set(c,'{lines}',lines);
 end if;

 result:=private.apply_store_command_before_transfer_stock_cost(s,c,op,stamp,is_admin);
 if kind='branchTransferSend' then
  if return_id is not null then
   select jsonb_agg(l.value||jsonb_build_object('originalProductId',o.value->>'originalProductId') order by l.ordinality)
   into forwarded_lines
   from private.branch_transfer_outbox t
   cross join lateral jsonb_array_elements(t.body->'lines') with ordinality l
   join lateral jsonb_array_elements(options) o(value) on o.value->>'productId'=l.value->>'productId'
   where t.id=op and t.org_id=branch;
   update private.branch_transfer_outbox t
   set body=t.body||jsonb_build_object('lines',forwarded_lines,'returnOf',return_id,'returnNumber',return_number)
   where t.id=op and t.org_id=branch;
  elsif branch='ff283a62-e04d-4832-8388-3a97bb69c009'::uuid then
   select jsonb_agg(l.value||jsonb_build_object('dealerPrice',coalesce(p.value->'dealerPrice','0'::jsonb)) order by l.ordinality)
   into forwarded_lines
   from private.branch_transfer_outbox t
   cross join lateral jsonb_array_elements(t.body->'lines') with ordinality l
   join lateral jsonb_array_elements(s->'products') p(value) on p.value->>'id'=l.value->>'productId'
   where t.id=op and t.org_id=branch;
   update private.branch_transfer_outbox t set body=jsonb_set(t.body,'{lines}',forwarded_lines)
   where t.id=op and t.org_id=branch;
  end if;
 else
  select body into strict transfer_body from private.branch_transfer_inbox where id=c->>'transferId' and org_id=branch;
  return_number:=transfer_body->>'returnNumber';
  if branch='815acd79-6c54-498a-b394-f9aa9bdbc67a'::uuid then
   -- The transfer price becomes the catalog cost in Osh, even when the SKU was already stocked.
   for product_row in
    select p.ordinality-1 as pos,m.line->'transferUnitPrice' as cost
    from jsonb_array_elements(result->'movements') movement(value)
    cross join lateral jsonb_array_elements(movement.value->'lines') m(line)
    join lateral jsonb_array_elements(result->'products') with ordinality p(value,ordinality)
     on p.value->>'id'=m.line->>'productId'
    where movement.value->>'id'=op and jsonb_typeof(m.line->'transferUnitPrice')='number'
   loop
    result:=jsonb_set(result,array['products',product_row.pos::text,'cost'],product_row.cost);
   end loop;
  end if;
 end if;

 if return_number is not null then
  select ordinality::int-1 into strict movement_index from jsonb_array_elements(result->'movements') with ordinality where value->>'id'=op;
  result:=jsonb_set(result,array['movements',movement_index::text,'title'],to_jsonb('Возврат по передаче '||return_number));
 end if;
 return result;
end $$;

revoke all on function private.branch_transfer_return_options(jsonb,uuid,text),
 private.branch_transfer_receiving_lines(jsonb,uuid),
 private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
 private.apply_store_command_before_transfer_stock_cost(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;

do $$
declare
 history_sql text:=pg_get_functiondef('public.branch_transfer_history(text,integer)'::regprocedure);
 incoming_sql text:=pg_get_functiondef('public.branch_transfer_incoming()'::regprocedure);
 marker text:=$key$'onCredit',body->'onCredit'$key$;
 inbound_marker text:=$key$'onCredit',t.body->'onCredit'$key$;
begin
 if strpos(history_sql,marker)=0 or strpos(incoming_sql,inbound_marker)=0 then
  raise exception 'TRANSFER_HISTORY_TERMS_NOT_FOUND';
 end if;
 execute replace(history_sql,marker,$key$'returnNumber',body->>'returnNumber',$key$||marker);
 execute replace(incoming_sql,inbound_marker,$key$'returnNumber',t.body->>'returnNumber',$key$||inbound_marker);
end $$;
