alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_account_payments;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare
 kind text:=c->>'type';
 account_key text:=c->>'accountId';
 group_id text:=c->>'groupId';
 method text:=c->>'paymentMethod';
 note text:=btrim(coalesce(c->>'note',''));
 remaining bigint;
 payment bigint;
 debt_row record;
 part record;
 parts jsonb:='[]'::jsonb;
 part_number int:=0;
 advance_customer jsonb;
 advance_id text;
begin
 if kind not in ('accountPayment','accountPaymentVoid') or kind is null then
  if kind in ('paymentUpdate','paymentVoid') and exists(
   select 1 from jsonb_array_elements(s->'movements') as movement(value)
   where value->>'id'=c->>'paymentId' and value ? 'paymentGroupId'
  ) then raise exception 'GROUPED_PAYMENT'; end if;
  if kind in ('debtUpdate','debtVoid') and exists(
   select 1 from jsonb_array_elements(s->'debts') as debt(value)
   where value->>'id'=c->>'debtId' and value->'customerAdvance'='true'::jsonb
  ) then raise exception 'ADVANCE_FROM_PAYMENT'; end if;
  return private.apply_store_command_before_account_payments(s,c,op,stamp,is_admin);
 end if;

 if op is null or length(op) not between 1 and 128 then raise exception 'INVALID_COMMAND'; end if;
 if kind='accountPaymentVoid' and is_admin is not true then raise exception 'ADMIN_REQUIRED'; end if;
 if s->'processed' ? op then return s; end if;

 if kind='accountPayment' then
  remaining:=private.crm_number(c->'amount',100000000000);
  if remaining=0 or length(note)>200 or jsonb_typeof(c->'note') is distinct from 'string'
     or coalesce(method,'') not in ('cash','transfer') then raise exception 'INVALID_ACCOUNT_PAYMENT'; end if;

  for debt_row in
   with origins as (
    select value->>'debtId' as debt_id,min((value->>'at')::timestamptz) as started
    from jsonb_array_elements(s->'movements') m(value)
    where (value->>'kind' in ('sale','opening','purchase') or value->'customerAdvance'='true'::jsonb) and value ? 'debtId'
      and not coalesce((value->>'voided')::boolean,false)
    group by value->>'debtId'
   )
   select value as debt, ordinality-1 as position,
    (value->>'total')::bigint-(value->>'paid')::bigint as balance
   from jsonb_array_elements(s->'debts') with ordinality d(value,ordinality)
   left join origins on origins.debt_id=value->>'id'
   where (value->>'total')::bigint>(value->>'paid')::bigint
     and (value->>'side')||':'||case
      when nullif(value->>'supplierId','') is not null then 'supplier:'||(value->>'supplierId')
      when nullif(value->>'contactId','') is not null then 'contact:'||(value->>'contactId')
      else 'debt:'||(value->>'id') end =account_key
   order by coalesce(origins.started,((value->>'due')::date::timestamp at time zone 'UTC')),
    value->>'due', (value->>'id') collate "C"
  loop
   payment:=least(remaining,debt_row.balance);
   remaining:=remaining-payment;
   part_number:=part_number+1;
   if exists(select 1 from jsonb_array_elements(s->'movements') m(value) where value->>'id'=op||'/payment/'||part_number) then
    raise exception 'OPERATION_ID_CONFLICT';
   end if;
   s:=jsonb_set(s,array['debts',debt_row.position::text,'paid'],to_jsonb((debt_row.debt->>'paid')::bigint+payment));
   parts:=parts||jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
    'id',op||'/payment/'||part_number,'kind','payment','at',stamp,
    'title',case when debt_row.debt->>'side'='receivable' then 'Погашение долга клиента' else 'Оплата нашего долга' end,
    'cash',case when debt_row.debt->>'side'='receivable' then payment else -payment end,
    'revenue',0,'cogs',0,'expense',0,'category','Прочее','paymentMethod',method,'paymentNote',note,
    'debtId',debt_row.debt->>'id','contactId',debt_row.debt->>'contactId',
    'customerName',debt_row.debt->>'customerName','side',debt_row.debt->>'side','paymentGroupId',op
   )));
   exit when remaining=0;
  end loop;
  if remaining>0 then
   select value into advance_customer from jsonb_array_elements(s->'contacts') as contact(value)
    where account_key='receivable:contact:'||(value->>'id')
      and not coalesce((value->>'archived')::boolean,false);
   if advance_customer is null then
    if part_number=0 then raise exception 'DEBT_NOT_FOUND'; end if;
    raise exception 'OVERPAYMENT';
   end if;
   advance_id:=op||'/advance';
   if exists(select 1 from jsonb_array_elements(s->'debts') d(value) where value->>'id'=advance_id)
    or exists(select 1 from jsonb_array_elements(s->'movements') m(value) where value->>'id'=advance_id)
   then raise exception 'OPERATION_ID_CONFLICT'; end if;
   s:=jsonb_set(s,'{debts}',(s->'debts')||jsonb_build_array(jsonb_build_object(
    'id',advance_id,'contactId',advance_customer->>'id','customerName',advance_customer->>'name',
    'side','payable','total',remaining,'paid',0,'due',(stamp at time zone 'Asia/Bishkek')::date,
    'paused',true,'source','Аванс клиента','customerAdvance',true
   )));
   parts:=parts||jsonb_build_array(jsonb_build_object(
    'id',advance_id,'debtId',advance_id,'at',stamp,'kind','payment','title','Аванс от клиента',
    'cash',remaining,'revenue',0,'cogs',0,'expense',0,'category','Прочее','side','payable',
    'contactId',advance_customer->>'id','customerName',advance_customer->>'name','paymentMethod',method,
    'paymentGroupId',op,'paymentNote',note,'customerAdvance',true
   ));
  end if;
  s:=jsonb_set(s,'{movements}',(s->'movements')||parts);
 else
  for part in
   select value as movement, ordinality-1 as position
   from jsonb_array_elements(s->'movements') with ordinality m(value,ordinality)
   where value->>'kind'='payment' and value->>'paymentGroupId'=group_id and not coalesce((value->>'voided')::boolean,false)
  loop
   select value as debt, ordinality-1 as position into debt_row
   from jsonb_array_elements(s->'debts') with ordinality d(value,ordinality)
   where value->>'id'=part.movement->>'debtId';
   payment:=abs((part.movement->>'cash')::bigint);
   if debt_row.debt is null then raise exception 'INVALID_PAYMENT'; end if;
   if part.movement->'customerAdvance'='true'::jsonb then
    if (debt_row.debt->>'paid')::bigint<>0 then raise exception 'ADVANCE_ALREADY_REFUNDED'; end if;
    s:=jsonb_set(s,'{debts}',(s->'debts')-(debt_row.position::int));
   else
    if payment>(debt_row.debt->>'paid')::bigint then raise exception 'INVALID_PAYMENT'; end if;
    s:=jsonb_set(s,array['debts',debt_row.position::text,'paid'],to_jsonb((debt_row.debt->>'paid')::bigint-payment));
   end if;
   s:=jsonb_set(s,array['movements',part.position::text],part.movement||jsonb_build_object('voided',true,'voidedAt',stamp));
   part_number:=part_number+1;
  end loop;
  if part_number=0 then raise exception 'PAYMENT_NOT_FOUND'; end if;
 end if;
 return jsonb_set(s,'{processed}',coalesce(s->'processed','[]'::jsonb)||to_jsonb(op));
end
$$;

revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
 private.apply_store_command_before_account_payments(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
