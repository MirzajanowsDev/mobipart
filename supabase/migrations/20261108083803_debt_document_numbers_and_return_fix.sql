alter table private.stock_document_numbers drop constraint stock_document_numbers_kind_check;
alter table private.stock_document_numbers add constraint stock_document_numbers_kind_check
 check (kind in ('return','supplierReceipt','debtSale'));

create function private.number_debt_sales(branch uuid,payload jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare movements jsonb:=payload->'movements'; changed jsonb; sources jsonb;
begin
 if jsonb_typeof(movements) is distinct from 'array' then return payload; end if;
 with pending as (
  select m->>'id' as id,row_number() over(order by (m->>'at')::timestamptz,position) as offset_number
  from jsonb_array_elements(movements) with ordinality x(m,position)
  where m->>'kind'='sale' and nullif(m->>'debtId','') is not null and nullif(m->>'id','') is not null
   and not exists(select 1 from private.stock_document_numbers n where n.org_id=branch and n.kind='debtSale' and n.document_id=m->>'id')
 )
 insert into private.stock_document_numbers(org_id,kind,document_id,number)
 select branch,'debtSale',p.id,p.offset_number+coalesce((
  select max(n.number) from private.stock_document_numbers n where n.org_id=branch and n.kind='debtSale'
 ),0) from pending p;

 select coalesce(jsonb_object_agg(id,doc),'{}'::jsonb),coalesce(jsonb_object_agg(debt_id,doc) filter(where debt_id is not null),'{}'::jsonb)
 into changed,sources from (
  select m->>'id' as id,nullif(m->>'debtId','') as debt_id,
   'ДЛ-'||lpad(n.number::text,greatest(6,length(n.number::text)),'0') as doc,m->>'documentNumber' as old_number
  from jsonb_array_elements(movements) m
  join private.stock_document_numbers n on n.org_id=branch and n.kind='debtSale' and n.document_id=m->>'id'
  where m->>'kind'='sale'
 ) docs where doc is distinct from old_number;
 if changed='{}'::jsonb then return payload; end if;

 payload:=jsonb_set(payload,'{movements}',(
  select jsonb_agg(case
   when m->>'kind'='sale' and changed ? (m->>'id') then
    m||jsonb_build_object('documentNumber',changed->>(m->>'id'),'title','Продажа · '||(changed->>(m->>'id')))
   when m->>'kind'='return' and changed ? (m->>'saleId') then
    m||jsonb_build_object('title','Возврат · '||(changed->>(m->>'saleId')))
   else m end order by position)
  from jsonb_array_elements(movements) with ordinality x(m,position)
 ));
 return jsonb_set(payload,'{debts}',(
  select coalesce(jsonb_agg(case when sources ? (d->>'id') then jsonb_set(d,'{source}',sources->(d->>'id')) else d end order by position),'[]'::jsonb)
  from jsonb_array_elements(coalesce(payload->'debts','[]'::jsonb)) with ordinality x(d,position)
 ));
end $$;

create function private.number_debt_sales_on_snapshot() returns trigger
language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' and new.payload->'movements' is not distinct from old.payload->'movements' then return new; end if;
 new.payload:=private.number_debt_sales(new.org_id,new.payload);
 return new;
end $$;
revoke all on function private.number_debt_sales(uuid,jsonb),private.number_debt_sales_on_snapshot() from public,anon,authenticated;

-- Hold the same organization lock order as the normal command endpoint during the backfill.
lock table public.organizations in share row exclusive mode;
update public.store_crm_snapshots s
 set payload=private.number_debt_sales(s.org_id,s.payload),updated_at=clock_timestamp()
 where exists(select 1 from jsonb_array_elements(s.payload->'movements') m where m->>'kind'='sale' and nullif(m->>'debtId','') is not null);
create trigger number_debt_sales before insert or update of payload on public.store_crm_snapshots
 for each row execute function private.number_debt_sales_on_snapshot();

-- Use the same per-line discount allocation as the checkout quote for new returns.
-- Older returns keep their original calculation basis for subsequent partial returns.
create or replace function private.apply_store_command_before_line_discounts(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare kind text:=c->>'type'; sale jsonb; expected jsonb; sale_pos integer;
 d jsonb; debt_pos integer; target text; item jsonb; original jsonb; product jsonb; product_pos integer;
 selected jsonb:='[]'; qty bigint; returned_qty bigint; stock bigint;
 subtotal numeric; selected_subtotal numeric:=0; previous_subtotal numeric; previous_value bigint;
 amount bigint; line_amount bigint:=0; line_discount bigint; selective boolean; cost bigint:=0; outstanding bigint:=0; debt_reduction bigint; refund bigint; m jsonb;
begin
 if kind in ('saleVoid','saleUpdate','debtVoid','debtUpdate','paymentVoid','paymentUpdate') then
  target:=coalesce(c->>'saleId',c->>'debtId');
  if c ? 'paymentId' then select value->>'debtId' into target from jsonb_array_elements(s->'movements') where value->>'id'=c->>'paymentId';end if;
  if exists(select 1 from jsonb_array_elements(s->'movements') r where r->>'kind'='return' and not coalesce((r->>'voided')::boolean,false) and (r->>'saleId'=target or r->>'debtId'=target)) then raise exception 'SALE_HAS_RETURNS';end if;
 end if;
 if kind<>'saleReturn' then return private.apply_store_command_before_returns(s,c,op,stamp,is_admin);end if;
 if jsonb_typeof(c) is distinct from 'object' or op is null or length(op) not between 1 and 128 then raise exception 'INVALID_COMMAND';end if;
 if s->'processed' ? op then return s;end if;
 if c->>'paymentMethod' not in ('cash','transfer') or c->>'paymentMethod' is null then raise exception 'INVALID_PAYMENT_METHOD';end if;
 select value,ordinality::int-1 into sale,sale_pos from jsonb_array_elements(s->'movements') with ordinality x(value,ordinality) where value->>'id'=c->>'saleId' and value->>'kind'='sale' and not coalesce((value->>'voided')::boolean,false);
 if sale is null or jsonb_typeof(sale->'lines') is distinct from 'array' or jsonb_array_length(sale->'lines')=0 then raise exception 'DOCUMENT_NOT_FOUND';end if;
 expected:=sale;
 if not is_admin then expected:=private.redact_store_crm_payload(jsonb_build_object('products','[]'::jsonb,'movements',jsonb_build_array(sale)))#>'{movements,0}';end if;
 if expected is distinct from c->'expectedMovement' then raise exception 'STALE_STATE';end if;
 if jsonb_typeof(c->'lines') is distinct from 'array' or jsonb_array_length(c->'lines') not between 1 and 10000 then raise exception 'INVALID_RETURN';end if;
 for item in select value from jsonb_array_elements(c->'lines') loop
  qty:=private.crm_number(item->'qty',1000000);
  if qty=0 or coalesce(item->>'productId','')='' then raise exception 'INVALID_RETURN';end if;
 end loop;
 selective:=exists(select 1 from jsonb_array_elements(sale->'lines') l where l ? 'discount')
  and not exists(select 1 from jsonb_array_elements(s->'movements') r where r->>'kind'='return' and r->>'saleId'=sale->>'id'
   and not coalesce((r->>'voided')::boolean,false) and r->>'returnPricing' is distinct from 'line');
 for item in select jsonb_build_object('productId',value->>'productId','qty',sum((value->>'qty')::bigint)) from jsonb_array_elements(c->'lines') group by value->>'productId' loop
  qty:=(item->>'qty')::bigint;
  select value into original from jsonb_array_elements(sale->'lines') where value->>'productId'=item->>'productId';
  select coalesce(sum((l->>'qty')::bigint),0) into returned_qty from jsonb_array_elements(s->'movements') r cross join lateral jsonb_array_elements(coalesce(r->'lines','[]'::jsonb)) l where r->>'kind'='return' and r->>'saleId'=sale->>'id' and not coalesce((r->>'voided')::boolean,false) and l->>'productId'=item->>'productId';
  if original is null or qty>(original->>'qty')::bigint-returned_qty then raise exception 'RETURN_EXCEEDS_SALE';end if;
  select value,ordinality::int-1 into product,product_pos from jsonb_array_elements(s->'products') with ordinality x(value,ordinality) where value->>'id'=item->>'productId';
  if product is null then raise exception 'PRODUCT_NOT_FOUND';end if;
  stock:=(product->>'stock')::bigint+qty;
  if stock>1000000 then raise exception 'INVALID_QUANTITY';end if;
  s:=jsonb_set(s,array['products',product_pos::text,'stock'],to_jsonb(stock));
  if selective then
   line_discount:=round(coalesce((original->>'discount')::numeric,0)*(returned_qty+qty)/(original->>'qty')::numeric)
    -round(coalesce((original->>'discount')::numeric,0)*returned_qty/(original->>'qty')::numeric);
   line_amount:=line_amount+qty*(original->>'price')::bigint-line_discount;
   original:=original||jsonb_build_object('discount',line_discount);
  else
   original:=original-'discount'-'discountPercent';
  end if;
  selected:=selected||jsonb_build_array(original||jsonb_build_object('qty',qty));
  selected_subtotal:=selected_subtotal+qty*(original->>'price')::numeric;
  cost:=cost+qty*(original->>'cost')::bigint;
 end loop;
 select sum((value->>'qty')::numeric*(value->>'price')::numeric) into subtotal from jsonb_array_elements(sale->'lines');
 select coalesce(sum(-(r->>'revenue')::bigint),0) into previous_value from jsonb_array_elements(s->'movements') r where r->>'kind'='return' and r->>'saleId'=sale->>'id' and not coalesce((r->>'voided')::boolean,false);
 select coalesce(sum((l->>'qty')::numeric*(l->>'price')::numeric),0) into previous_subtotal from jsonb_array_elements(s->'movements') r cross join lateral jsonb_array_elements(coalesce(r->'lines','[]'::jsonb)) l where r->>'kind'='return' and r->>'saleId'=sale->>'id' and not coalesce((r->>'voided')::boolean,false);
 amount:=case when selective then line_amount when subtotal=0 then 0 else round((sale->>'revenue')::numeric*(previous_subtotal+selected_subtotal)/subtotal)::bigint-previous_value end;
 if amount<0 or amount+previous_value>(sale->>'revenue')::bigint then raise exception 'INVALID_RETURN';end if;
 if sale->>'debtId' is not null then
  select value,ordinality::int-1 into d,debt_pos from jsonb_array_elements(s->'debts') with ordinality x(value,ordinality) where value->>'id'=sale->>'debtId';
  if d is null or d->>'side'<>'receivable' then raise exception 'DEBT_NOT_FOUND';end if;
  if d is distinct from c->'expectedDebt' then raise exception 'STALE_STATE';end if;
  outstanding:=(d->>'total')::bigint-(d->>'paid')::bigint;
 end if;
 debt_reduction:=least(outstanding,amount);refund:=amount-debt_reduction;
 if d is not null then s:=jsonb_set(s,array['debts',debt_pos::text,'total'],to_jsonb((d->>'total')::bigint-debt_reduction));end if;
 sale:=sale||jsonb_build_object('returnRevision',coalesce((sale->>'returnRevision')::integer,0)+1);
 s:=jsonb_set(s,array['movements',sale_pos::text],sale);
 m:=jsonb_strip_nulls(jsonb_build_object('id',op,'at',stamp,'kind','return','title','Возврат · '||coalesce(sale->>'documentNumber',sale->>'title'),
  'saleId',sale->>'id','debtId',sale->>'debtId','contactId',coalesce(d->>'contactId',sale->>'contactId'),'customerName',coalesce(d->>'customerName',sale->>'customerName'),
  'category','Возвраты','returnPricing',case when selective then 'line' else 'legacy' end,'paymentMethod',c->>'paymentMethod','lines',selected,'cash',-refund,'revenue',-amount,'cogs',-cost,'expense',0,'debtReduction',debt_reduction));
 s:=jsonb_set(s-'activity','{movements}',(s->'movements')||jsonb_build_array(m));
 return jsonb_set(s,'{processed}',coalesce(s->'processed','[]'::jsonb)||to_jsonb(op));
end $$;
