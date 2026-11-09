create table private.branch_transfer_counters (org_id uuid primary key references public.organizations(id), last_number bigint not null);
alter table private.branch_transfer_counters enable row level security;
revoke all on private.branch_transfer_counters from public,anon,authenticated;

create function private.format_branch_transfer_number(n bigint) returns text
language sql immutable strict set search_path='' as $$
 select 'ФП-'||lpad(n::text,greatest(5,length(n::text)),'0')
$$;
revoke all on function private.format_branch_transfer_number(bigint) from public,anon,authenticated;

-- Serialize the backfill with existing branch commands.
lock table public.organizations in share row exclusive mode;
with numbered as (
 select id,row_number() over(partition by org_id order by (body->>'at')::timestamptz,id) as n
 from private.branch_transfer_outbox
) update private.branch_transfer_outbox o
 set body=jsonb_set(o.body,'{number}',to_jsonb(private.format_branch_transfer_number(n.n)))
 from numbered n where n.id=o.id;
insert into private.branch_transfer_counters(org_id,last_number)
 select org_id,count(*) from private.branch_transfer_outbox group by org_id;

update public.store_crm_snapshots s
 set payload=jsonb_set(s.payload,'{movements}',(
  select jsonb_agg(case when o.id is null then m else jsonb_set(m,'{documentNumber}',o.body->'number') end order by position)
  from jsonb_array_elements(s.payload->'movements') with ordinality x(m,position)
  left join private.branch_transfer_outbox o on o.id=m->>'id' and o.org_id=s.org_id and m->>'stockDocument'='branchTransferSend'
 )),updated_at=clock_timestamp()
 where exists(select 1 from jsonb_array_elements(s.payload->'movements') m
  join private.branch_transfer_outbox o on o.id=m->>'id' and o.org_id=s.org_id where m->>'stockDocument'='branchTransferSend');

create function private.allocate_branch_transfer_number() returns trigger
language plpgsql set search_path='' as $$
declare next_number bigint;
begin
 insert into private.branch_transfer_counters as c(org_id,last_number) values(new.org_id,1)
 on conflict(org_id) do update set last_number=c.last_number+1 returning last_number into next_number;
 new.body:=jsonb_set(new.body,'{number}',to_jsonb(private.format_branch_transfer_number(next_number)));
 return new;
end $$;
revoke all on function private.allocate_branch_transfer_number() from public,anon,authenticated;
create trigger allocate_branch_transfer_number before insert on private.branch_transfer_outbox
 for each row execute function private.allocate_branch_transfer_number();

create or replace function private.apply_store_command_before_receipt_products(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare
 kind text:=c->>'type'; result jsonb; item jsonb; product jsonb; movement jsonb; contact jsonb; supplier jsonb;
 member public.memberships; destination uuid; incoming private.branch_transfer_inbox; lines jsonb:='[]'; positions jsonb;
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
  destination:=private.branch_transfer_peer(member.org_id);
  if destination is null then raise exception 'INVALID_TRANSFER_DESTINATION'; end if;
  -- Check configuration before reducing available stock.
  perform private.sign_branch_transfer(op);
  positions:=c->'lines';
  label:=case when destination='815acd79-6c54-498a-b394-f9aa9bdbc67a'::uuid then 'Передача в Ош' else 'Передача в Кара-Суу' end;
 else
  member:=private.store_member();
  select * into incoming from private.branch_transfer_inbox where id=c->>'transferId' and org_id=member.org_id for update;
  if incoming.id is null or incoming.accepted_at is not null then raise exception 'TRANSFER_UNAVAILABLE'; end if;
  if private.branch_transfer_peer(member.org_id) is null or incoming.body->>'from' is distinct from private.branch_transfer_peer(member.org_id)::text then raise exception 'INVALID_TRANSFER_DESTINATION'; end if;
  positions:=incoming.body->'lines';
  number:=incoming.body->>'number';
  label:=case when member.org_id='815acd79-6c54-498a-b394-f9aa9bdbc67a'::uuid then 'Приёмка из Кара-Суу' else 'Приёмка из Оша' end;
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
   jsonb_build_object('id',op,'at',stamp,'from',member.org_id,'to',destination,'lines',lines))
  returning body->>'number' into number;
  movement:=jsonb_set(movement,'{documentNumber}',to_jsonb(number));
 elsif kind='branchTransferAccept' then
  update private.branch_transfer_inbox set accepted_at=stamp where id=incoming.id;
 end if;
 result:=jsonb_set(result,'{movements}',coalesce(s->'movements','[]')||jsonb_build_array(movement));
 return jsonb_set(result,'{processed}',coalesce(s->'processed','[]')||to_jsonb(op));
end $$;
