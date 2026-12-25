-- Recover attachments from the source branch even for transfers created by older clients.
create function public.branch_transfer_recovery_ticket(p_id text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare member public.memberships; ticket text;
begin
 member:=private.store_member();
 if member.role not in ('OWNER','MANAGER') then raise exception 'ADMIN_REQUIRED'; end if;
 select jsonb_build_object('id',t.id,'from',member.org_id,'to',t.body->>'from',
  'until',extract(epoch from statement_timestamp()+interval '5 minutes')::bigint)::text into ticket
 from private.branch_transfer_inbox t where t.org_id=member.org_id and t.id=p_id and t.cancelled_at is null
  and t.body->>'from'=private.branch_transfer_peer(member.org_id)::text;
 if ticket is null then raise exception 'TRANSFER_UNAVAILABLE'; end if;
 return jsonb_build_object('body',ticket,'signature',private.sign_branch_transfer('recover-photo:'||ticket));
end $$;

create function public.branch_transfer_recovery_sources(p_body text,p_signature text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare request jsonb; requester uuid; source_branch uuid; photos jsonb;
begin
 if length(p_body)>4096 or not private.transfer_status_signature_valid('recover-photo:',p_body,p_signature) then
  raise exception 'INVALID_TRANSFER_SIGNATURE';
 end if;
 request:=p_body::jsonb;
 requester:=(request->>'from')::uuid;
 source_branch:=private.branch_transfer_peer(requester);
 if source_branch is null or request->>'to' is distinct from source_branch::text
  or (request->>'until')::bigint not between extract(epoch from statement_timestamp()) and extract(epoch from statement_timestamp())+360 then
  raise exception 'INVALID_TRANSFER_DESTINATION';
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('position',line.position,'path',o.name) order by line.position),'[]'::jsonb)
 into photos
 from private.branch_transfer_outbox t
 left join public.store_crm_snapshots s on s.org_id=t.org_id
 cross join lateral jsonb_array_elements(t.body->'lines') with ordinality line(value,position)
 left join lateral jsonb_array_elements(s.payload->'products') product(value) on product.value->>'id'=line.value->>'productId'
 join storage.objects o on o.bucket_id='product-photos' and o.name=substring(coalesce(line.value->>'photoUri',product.value->>'photoUri') from 11)
  and o.name like source_branch::text||'/%' and coalesce(line.value->>'photoUri',product.value->>'photoUri') like 'storage://%'
 where t.id=request->>'id' and t.org_id=source_branch and t.body->>'to'=requester::text and t.cancelled_at is null;
 return photos;
end $$;

-- Either a staged attachment or a directly recovered attachment ends up at the same verified storage path.
do $$
declare
 definition text:=replace(pg_get_functiondef('private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)'::regprocedure),chr(13)||chr(10),chr(10));
 marker text:=$m$    not exists(select 1 from private.branch_transfer_photos p where p.transfer_id=receiving_id and p.position=a.position)
    or $m$;
begin
 if strpos(definition,marker)=0 then raise exception 'TRANSFER_PHOTO_VALIDATION_NOT_FOUND'; end if;
 execute replace(definition,marker,'    ');
end $$;

alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_transfer_details;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare
 kind text:=c->>'type'; transfer_id text:=c->>'transferId';
 branch uuid; inbox private.branch_transfer_inbox; receipt jsonb; result jsonb; products jsonb;
 edits jsonb; mapped jsonb; incoming_lines jsonb;
begin
 if kind is null or kind not in ('branchTransferAccept','branchTransferRestoreDetails') or coalesce(s->'processed' ? op,false) then
  return private.apply_store_command_before_transfer_details(s,c,op,stamp,is_admin);
 end if;
 if is_admin is not true then raise exception 'ADMIN_REQUIRED'; end if;
 branch:=(private.store_member()).org_id;
 select * into inbox from private.branch_transfer_inbox t
  where t.id=transfer_id and t.org_id=branch and t.cancelled_at is null for update;
 if not found then raise exception 'TRANSFER_UNAVAILABLE'; end if;
 incoming_lines:=inbox.body->'lines';

 if kind='branchTransferRestoreDetails' then
  if inbox.accepted_at is null then raise exception 'TRANSFER_UNAVAILABLE'; end if;
  select value into receipt from jsonb_array_elements(s->'movements')
   where value->>'stockDocument'='branchTransferAccept' and value->>'documentNumber'=inbox.body->>'number'
    and (value->>'at')::timestamptz=inbox.accepted_at;
  if receipt is null then raise exception 'TRANSFER_UNAVAILABLE'; end if;
  result:=jsonb_set(s,'{processed}',coalesce(s->'processed','[]'::jsonb)||to_jsonb(op));
  edits:=c->'catalogPrices';
  if edits is not null then
   if branch<>'815acd79-6c54-498a-b394-f9aa9bdbc67a'::uuid or jsonb_typeof(edits) is distinct from 'array'
     or jsonb_array_length(edits) not between 1 and 100 then raise exception 'INVALID_TRANSFER_CATALOG_PRICE'; end if;
   if exists(select 1 from jsonb_array_elements(edits) e
    where jsonb_typeof(e->'productId') is distinct from 'string'
     or not (e ? 'price' or e ? 'dealerPrice')
     or (e ? 'price' and jsonb_typeof(e->'price') is distinct from 'number')
     or (e ? 'dealerPrice' and jsonb_typeof(e->'dealerPrice') is distinct from 'number'))
    or (select count(*)<>count(distinct e->>'productId') from jsonb_array_elements(edits) e) then raise exception 'INVALID_TRANSFER_CATALOG_PRICE'; end if;
   select jsonb_object_agg(r.line->>'productId',jsonb_strip_nulls(jsonb_build_object(
    'price',case when e ? 'price' then private.crm_number(e->'price',99999999999) end,
    'dealerPrice',case when e ? 'dealerPrice' then private.crm_number(e->'dealerPrice',99999999999) end)))
   into mapped from jsonb_array_elements(incoming_lines) with ordinality i(line,position)
    join jsonb_array_elements(receipt->'lines') with ordinality r(line,position) using(position)
    join jsonb_array_elements(edits) e on e->>'productId'=i.line->>'productId';
   if mapped is null or (select count(*) from jsonb_object_keys(mapped))<>jsonb_array_length(edits) then raise exception 'INVALID_TRANSFER_CATALOG_PRICE'; end if;
  end if;
 else
  result:=private.apply_store_command_before_transfer_details(s,c,op,stamp,is_admin);
  select value into strict receipt from jsonb_array_elements(result->'movements')
   where value->>'id'=op and value->>'stockDocument'='branchTransferAccept';
 end if;

 with recovered as (
  select distinct on (r.line->>'productId') r.line->>'productId' as product_id,'storage://'||o.name as uri
  from jsonb_array_elements(receipt->'lines') with ordinality r(line,position)
  join storage.objects o on o.bucket_id='product-photos' and
   o.name=branch::text||'/branch-transfer/'||transfer_id||'/'||r.position::text||'.jpg'
  order by r.line->>'productId',r.position
 )
 select jsonb_agg(p.value||coalesce(mapped->(p.value->>'id'),'{}'::jsonb)||
  case when recovered.uri is not null and nullif(p.value->>'photoUri','') is null then jsonb_build_object('photoUri',recovered.uri) else '{}'::jsonb end
  order by p.ordinality) into products
 from jsonb_array_elements(result->'products') with ordinality p
 left join recovered on recovered.product_id=p.value->>'id';
 return jsonb_set(result,'{products}',coalesce(products,'[]'::jsonb));
end $$;

-- Kara-Suu reads Osh's payable ledger, so payments recorded in Osh cannot be counted twice.
create function public.branch_balance_ticket() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare member public.memberships; ticket text;
begin
 member:=private.store_member();
 if member.role not in ('OWNER','MANAGER') or member.org_id<>'ff283a62-e04d-4832-8388-3a97bb69c009'::uuid then
  raise exception 'ADMIN_REQUIRED';
 end if;
 ticket:=jsonb_build_object('from',member.org_id,'to',private.branch_transfer_peer(member.org_id),
  'until',extract(epoch from statement_timestamp()+interval '2 minutes')::bigint)::text;
 return jsonb_build_object('body',ticket,'signature',private.sign_branch_transfer('balance:'||ticket));
end $$;

create function public.branch_balance_peer(p_body text,p_signature text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare request jsonb; receivable jsonb;
begin
 if length(p_body)>4096 or not private.transfer_status_signature_valid('balance:',p_body,p_signature) then raise exception 'INVALID_TRANSFER_SIGNATURE'; end if;
 request:=p_body::jsonb;
 if request->>'from' is distinct from 'ff283a62-e04d-4832-8388-3a97bb69c009'
  or request->>'to' is distinct from '815acd79-6c54-498a-b394-f9aa9bdbc67a'
  or (request->>'until')::bigint not between extract(epoch from statement_timestamp()) and extract(epoch from statement_timestamp())+180
 then raise exception 'INVALID_TRANSFER_DESTINATION'; end if;
 select jsonb_build_object('remaining',coalesce(sum((d->>'total')::bigint-(d->>'paid')::bigint),0),
  'debts',coalesce(jsonb_agg(jsonb_build_object('id',d->>'id','source',d->>'source','due',d->>'due',
   'total',d->'total','paid',d->'paid') order by d->>'due') filter(where (d->>'total')::bigint>(d->>'paid')::bigint),'[]'::jsonb))
 into receivable
 from public.store_crm_snapshots s cross join lateral jsonb_array_elements(s.payload->'debts') d
 where s.org_id='815acd79-6c54-498a-b394-f9aa9bdbc67a'::uuid and d->>'branchPeerId'=request->>'from' and d->>'side'='payable';
 return receivable;
end $$;

revoke all on function public.branch_transfer_recovery_ticket(text),public.branch_transfer_recovery_sources(text,text),
 public.branch_balance_ticket(),public.branch_balance_peer(text,text),private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
 private.apply_store_command_before_transfer_details(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
grant execute on function public.branch_transfer_recovery_ticket(text),public.branch_balance_ticket() to authenticated;
grant execute on function public.branch_transfer_recovery_sources(text,text) to service_role;
grant execute on function public.branch_balance_peer(text,text) to anon;
