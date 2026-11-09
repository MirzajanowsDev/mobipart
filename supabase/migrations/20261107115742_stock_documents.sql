create extension if not exists pgcrypto with schema extensions;

create table private.branch_transfer_outbox (
 id text primary key,
 org_id uuid not null,
 body jsonb not null,
 delivered boolean not null default false
);
create table private.branch_transfer_inbox (
 id text primary key,
 org_id uuid not null,
 body jsonb not null,
 accepted_at timestamptz
);
revoke all on private.branch_transfer_outbox, private.branch_transfer_inbox from public, anon, authenticated;
alter table private.branch_transfer_outbox enable row level security;
alter table private.branch_transfer_inbox enable row level security;

-- Give the same Vault secret to both projects. The browser never receives the key.
create function private.sign_branch_transfer(body text) returns text
language plpgsql stable set search_path='' as $$
declare secret text;
begin
 select decrypted_secret into secret from vault.decrypted_secrets where name='mobipart_transfer_key';
 if secret is null then raise exception 'TRANSFER_NOT_CONFIGURED'; end if;
 return encode(extensions.hmac(convert_to(body,'UTF8'),convert_to(secret,'UTF8'),'sha256'),'hex');
end $$;
revoke all on function private.sign_branch_transfer(text) from public,anon,authenticated;

create function public.branch_transfer_outgoing() returns jsonb
language plpgsql security definer set search_path='' as $$
declare member public.memberships;
begin
 member:=private.store_member();
 if member.role not in ('OWNER','MANAGER') then raise exception 'ADMIN_REQUIRED'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',id,'body',body::text,'signature',private.sign_branch_transfer(body::text)))
  from (select id,body from private.branch_transfer_outbox where org_id=member.org_id and not delivered order by id limit 50) rows),'[]'::jsonb);
end $$;
create function public.branch_transfer_delivered(p_id text) returns void
language plpgsql security definer set search_path='' as $$
declare member public.memberships;
begin
 member:=private.store_member();
 if member.role not in ('OWNER','MANAGER') then raise exception 'ADMIN_REQUIRED'; end if;
 update private.branch_transfer_outbox set delivered=true where id=p_id and org_id=member.org_id;
end $$;
create function public.branch_transfer_deliver(p_body text,p_signature text) returns void
language plpgsql security definer set search_path='' as $$
declare body jsonb; destination constant uuid:='815acd79-6c54-498a-b394-f9aa9bdbc67a';
begin
 if p_body is null or length(p_body)>200000 or p_signature is null or p_signature !~ '^[0-9a-f]{64}$'
  or extensions.digest(p_signature,'sha256') is distinct from extensions.digest(private.sign_branch_transfer(p_body),'sha256') then
  raise exception 'INVALID_TRANSFER_SIGNATURE';
 end if;
 body:=p_body::jsonb;
 if body->>'from' is distinct from 'ff283a62-e04d-4832-8388-3a97bb69c009' or body->>'to' is distinct from destination::text
  or not exists(select 1 from public.organizations where id=destination) then raise exception 'INVALID_TRANSFER_DESTINATION'; end if;
 insert into private.branch_transfer_inbox(id,org_id,body) values(body->>'id',destination,body) on conflict(id) do nothing;
end $$;
create function public.branch_transfer_incoming() returns jsonb
language plpgsql security definer set search_path='' as $$
declare member public.memberships;
begin
 member:=private.store_member();
 if member.role not in ('OWNER','MANAGER') then raise exception 'ADMIN_REQUIRED'; end if;
 return coalesce((select jsonb_agg(body order by body->>'at') from private.branch_transfer_inbox where org_id=member.org_id and accepted_at is null),'[]'::jsonb);
end $$;
revoke all on function public.branch_transfer_outgoing(),public.branch_transfer_delivered(text),public.branch_transfer_deliver(text,text),public.branch_transfer_incoming() from public,anon,authenticated;
grant execute on function public.branch_transfer_outgoing(),public.branch_transfer_delivered(text),public.branch_transfer_incoming() to authenticated;
grant execute on function public.branch_transfer_deliver(text,text) to anon;

alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean) rename to apply_store_command_before_stock_documents;
create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare
 kind text:=c->>'type'; result jsonb; item jsonb; product jsonb; movement jsonb; contact jsonb; supplier jsonb;
 member public.memberships; incoming private.branch_transfer_inbox; lines jsonb:='[]'; positions jsonb;
 pos integer; qty bigint; cost bigint; stock bigint; total bigint:=0; part text; number text; label text;
begin
 if kind='saleReturn' then
  if c ? 'returnContactId' then
   select value into contact from jsonb_array_elements(s->'contacts') where value->>'id'=c->>'returnContactId' and not coalesce((value->>'archived')::boolean,false);
   if contact is null then raise exception 'CONTACT_NOT_FOUND'; end if;
   if exists(select 1 from jsonb_array_elements(s->'movements') m where m->>'id'=c->>'saleId'
     and coalesce(nullif(m->>'contactId',''),(select nullif(d->>'contactId','') from jsonb_array_elements(s->'debts') d where d->>'id'=m->>'debtId'),contact->>'id')<>contact->>'id')
   then raise exception 'RETURN_CONTACT_MISMATCH'; end if;
  end if;
  result:=private.apply_store_command_before_stock_documents(s,c,op,stamp,is_admin);
  select ordinality::integer-1,value into pos,movement from jsonb_array_elements(result->'movements') with ordinality x(value,ordinality) where value->>'id'=op;
  if pos is null or movement ? 'documentNumber' then return result; end if;
  number:='ВЗ-'||upper(substr(replace(op,'-',''),1,12));
  movement:=movement||jsonb_build_object('documentNumber',number);
  if contact is not null then movement:=movement||jsonb_build_object('contactId',contact->>'id','customerName',contact->>'name'); end if;
  return jsonb_set(result,array['movements',pos::text],movement);
 end if;
 if kind not in ('supplierAdd','supplierReceipt','branchTransferSend','branchTransferAccept') then
  return private.apply_store_command_before_stock_documents(s,c,op,stamp,is_admin);
 end if;
 if not is_admin then raise exception 'ADMIN_REQUIRED'; end if;
 if op is null or op !~ '^[0-9a-f-]{36}$' then raise exception 'INVALID_COMMAND'; end if;
 if s->'processed' ? op then return s; end if;
 if kind='supplierAdd' then
  label:=btrim(coalesce(c->>'name',''));
  if jsonb_typeof(c->'name') is distinct from 'string' or jsonb_typeof(c->'phone') is distinct from 'string'
   or length(label) not between 1 and 120 or length(coalesce(c->>'phone',''))>80 then raise exception 'INVALID_SUPPLIER'; end if;
  if exists(select 1 from jsonb_array_elements(coalesce(s->'suppliers','[]')) p where lower(p->>'name')=lower(label)) then raise exception 'SUPPLIER_EXISTS'; end if;
  s:=jsonb_set(s,'{suppliers}',coalesce(s->'suppliers','[]')||jsonb_build_array(jsonb_build_object('id',op,'name',label,'phone',btrim(coalesce(c->>'phone','')))));
  return jsonb_set(s,'{processed}',coalesce(s->'processed','[]')||to_jsonb(op));
 end if;
 if kind='supplierReceipt' then
  select value into supplier from jsonb_array_elements(coalesce(s->'suppliers','[]')) where value->>'id'=c->>'supplierId';
  if supplier is null then raise exception 'INVALID_SUPPLIER'; end if;
  positions:=c->'lines';
  number:='НК-'||upper(substr(replace(op,'-',''),1,12));
  label:='Приёмка · '||(supplier->>'name');
 elsif kind='branchTransferSend' then
  member:=private.store_member();
  if member.org_id::text<>'ff283a62-e04d-4832-8388-3a97bb69c009' then raise exception 'INVALID_TRANSFER_DESTINATION'; end if;
  -- Check configuration before reducing available stock.
  perform private.sign_branch_transfer(op);
  positions:=c->'lines';
  number:='ФП-'||upper(substr(replace(op,'-',''),1,12));
  label:='Передача в Ош';
 else
  member:=private.store_member();
  select * into incoming from private.branch_transfer_inbox where id=c->>'transferId' and org_id=member.org_id for update;
  if incoming.id is null or incoming.accepted_at is not null then raise exception 'TRANSFER_UNAVAILABLE'; end if;
  positions:=incoming.body->'lines';
  number:=incoming.body->>'number';
  label:='Приёмка из Кара-Суу';
 end if;
 if jsonb_typeof(positions) is distinct from 'array' or jsonb_array_length(positions) not between 1 and 100 then raise exception 'INVALID_QUANTITY'; end if;
 if (select count(*)<>count(distinct value->>'productId') from jsonb_array_elements(positions)) then raise exception 'INVALID_COMMAND'; end if;
 result:=s;
 for item in select value from jsonb_array_elements(positions) loop
  qty:=private.crm_number(item->'qty',1000000);
  if qty=0 then raise exception 'INVALID_QUANTITY'; end if;
  part:=op||'-'||jsonb_array_length(lines)::text;
  if kind='branchTransferAccept' then
   select value into product from jsonb_array_elements(result->'products') where value->>'id'=item->>'productId';
   if product is null and nullif(item->>'code','') is not null then
    if (select count(*) from jsonb_array_elements(result->'products') where value->>'code'=item->>'code')>1 then
     raise exception 'TRANSFER_PRODUCT_AMBIGUOUS';
    end if;
    select value into product from jsonb_array_elements(result->'products') where value->>'code'=item->>'code';
   end if;
   if product is null then
    product:=jsonb_build_object('id',item->>'productId','name',item->>'name','code',item->>'code','article',item->>'article',
     'category',item->>'category','price',item->'salePrice','cost',item->'cost','stock',0,'minimum',0,'unit',item->>'unit');
    result:=private.apply_store_command_before_stock_documents(result,jsonb_build_object('type','product','product',product),part||'-new',stamp,true);
   elsif coalesce(product->>'unit','шт.') is distinct from coalesce(item->>'unit','шт.') then
    raise exception 'TRANSFER_UNIT_MISMATCH';
   end if;
  else
   select value,ordinality::integer-1 into product,pos from jsonb_array_elements(result->'products') with ordinality x(value,ordinality) where value->>'id'=item->>'productId';
  end if;
  if product is null or coalesce((product->>'archived')::boolean,false) then raise exception 'PRODUCT_NOT_FOUND'; end if;
  if kind='branchTransferSend' then
   stock:=(product->>'stock')::bigint-qty;
   if stock<0 then raise exception 'INSUFFICIENT_STOCK'; end if;
   result:=jsonb_set(result,array['products',pos::text,'stock'],to_jsonb(stock));
   cost:=(product->>'cost')::bigint;
  else
   cost:=private.crm_number(item->'cost',100000000000);
   if kind='supplierReceipt' then total:=total+qty*cost; end if;
   if total>100000000000 then raise exception 'INVALID_NUMBER'; end if;
   result:=private.apply_store_command_before_stock_documents(result,jsonb_build_object('type','purchase','productId',product->>'id',
    'qty',qty,'cost',cost,'paid',qty*cost,'contactId','','due',stamp::date),part,stamp,true);
  end if;
  lines:=lines||jsonb_build_array(jsonb_build_object('productId',product->>'id','name',product->>'name','qty',qty,
   'price',cost,'cost',cost,'unit',coalesce(product->>'unit','шт.'))||
   case when kind='branchTransferSend' then jsonb_build_object('code',product->>'code','article',coalesce(product->>'article',''),
    'category',product->>'category','salePrice',product->'price') else '{}'::jsonb end);
 end loop;
 movement:=jsonb_build_object('id',op,'at',stamp,'kind','purchase','title',label,'documentNumber',number,
  'category',case when kind='supplierReceipt' then 'Закупка' else 'Межфилиальная передача' end,
  'stockDocument',kind,'lines',lines,'cash',-total,'revenue',0,'cogs',0,'expense',0);
 if supplier is not null then movement:=movement||jsonb_build_object('customerName',supplier->>'name'); end if;
 if kind='branchTransferSend' then
  insert into private.branch_transfer_outbox(id,org_id,body) values(op,member.org_id,
   jsonb_build_object('id',op,'number',number,'at',stamp,'from',member.org_id,'to','815acd79-6c54-498a-b394-f9aa9bdbc67a','lines',lines));
 elsif kind='branchTransferAccept' then
  update private.branch_transfer_inbox set accepted_at=stamp where id=incoming.id;
 end if;
 result:=jsonb_set(result,'{movements}',coalesce(s->'movements','[]')||jsonb_build_array(movement));
 return jsonb_set(result,'{processed}',coalesce(s->'processed','[]')||to_jsonb(op));
end $$;
revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),private.apply_store_command_before_stock_documents(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;

alter function private.redact_store_crm_payload(jsonb) rename to redact_store_crm_payload_before_suppliers;
create function private.redact_store_crm_payload(source jsonb) returns jsonb
language sql immutable set search_path='' as $$
 select private.redact_store_crm_payload_before_suppliers(source-'suppliers')
$$;
revoke all on function private.redact_store_crm_payload(jsonb),private.redact_store_crm_payload_before_suppliers(jsonb) from public,anon,authenticated;
