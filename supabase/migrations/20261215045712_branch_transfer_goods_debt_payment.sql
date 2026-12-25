-- Goods settle branch debts without recording a cash receipt or expense.
create function private.open_branch_goods_debt(s jsonb, op text, stamp timestamptz, peer uuid, side text, total bigint, title text)
returns jsonb language plpgsql set search_path='' as $$
declare debt_id text:=op||'-goods-debt'; peer_name text;
begin
 peer_name:=case when peer='815acd79-6c54-498a-b394-f9aa9bdbc67a'::uuid then 'Mobipart Ош' else 'Кара-Суу' end;
 s:=jsonb_set(s,'{debts}',coalesce(s->'debts','[]'::jsonb)||jsonb_build_array(jsonb_build_object(
  'id',debt_id,'branchPeerId',peer,'contactId','','customerName',peer_name,'side',side,'total',total,'paid',0,
  'due',(stamp at time zone 'Asia/Bishkek')::date,'paused',true,'source',title)));
 return jsonb_set(s,'{movements}',coalesce(s->'movements','[]'::jsonb)||jsonb_build_array(jsonb_build_object(
  'id',debt_id,'at',stamp,'title',title,'kind','opening','category','Межфилиальная передача',
  'debtId',debt_id,'goodsTransferId',op,'side',side,'cash',0,'revenue',0,'cogs',0,'expense',0,'amount',total)));
end $$;

create function private.reverse_branch_goods_payment(s jsonb, op text, stamp timestamptz)
returns jsonb language plpgsql set search_path='' as $$
declare
 applied record;
 credit record;
 unpaid bigint;
begin
 for applied in
  select (m.ordinality-1)::integer as movement_index,(d.ordinality-1)::integer as debt_index,
   (m.value->>'amount')::bigint as amount,(d.value->>'paid')::bigint as paid
  from jsonb_array_elements(s->'movements') with ordinality m
  join jsonb_array_elements(s->'debts') with ordinality d on d.value->>'id'=m.value->>'debtId'
  where m.value->>'goodsTransferId'=op and m.value->'goodsPayment'='true'::jsonb
   and not coalesce((m.value->>'voided')::boolean,false)
 loop
  s:=jsonb_set(s,array['debts',applied.debt_index::text,'paid'],to_jsonb(applied.paid-applied.amount));
  s:=jsonb_set(s,array['movements',applied.movement_index::text],
   (s->'movements'->applied.movement_index)||jsonb_build_object('voided',true,'voidedAt',stamp));
 end loop;

 select (d.ordinality-1)::integer as debt_index,(d.value->>'total')::bigint as total,(d.value->>'paid')::bigint as paid
 into credit from jsonb_array_elements(s->'debts') with ordinality d
 where d.value->>'id'=op||'-goods-debt' and d.value->>'side'='receivable';
 if found then
  unpaid:=credit.total-credit.paid;
  if unpaid>0 then
   s:=jsonb_set(s,array['debts',credit.debt_index::text,'total'],to_jsonb(credit.paid));
   s:=jsonb_set(s,'{movements}',s->'movements'||jsonb_build_array(jsonb_build_object(
    'id',op||'-goods-cancel','at',stamp,'title','Отмена зачёта по передаче','kind','payment','category','Межфилиальная передача',
    'debtId',op||'-goods-debt','goodsTransferId',op,'goodsPayment',true,'cash',0,'revenue',0,'cogs',0,'expense',0,'amount',unpaid)));
  end if;
  if credit.paid>0 then
   s:=private.open_branch_goods_debt(s,op||'-cancel',stamp,'ff283a62-e04d-4832-8388-3a97bb69c009'::uuid,
    'payable',credit.paid,'Возврат оплаты после отмены передачи');
  end if;
 end if;
 return s;
end $$;

alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_goods_payment;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare
 kind text:=c->>'type';
 kara constant uuid:='ff283a62-e04d-4832-8388-3a97bb69c009';
 osh constant uuid:='815acd79-6c54-498a-b394-f9aa9bdbc67a';
 branch uuid;
 result jsonb;
 envelope jsonb;
 charge numeric;
 original_lines jsonb;
 matched int;
 balance bigint;
 paid_goods bigint;
 part bigint;
 position int;
 entry record;
 document_label text;
begin
 if coalesce(s->'processed' ? op,false) then
  return private.apply_store_command_before_goods_payment(s,c,op,stamp,is_admin);
 end if;
 if kind in ('accountPaymentVoid','paymentVoid','paymentUpdate') and exists(
  select 1 from jsonb_array_elements(s->'movements') m
  where m->'goodsPayment'='true'::jsonb and (
   (kind='accountPaymentVoid' and m->>'paymentGroupId'=c->>'groupId')
   or (kind<>'accountPaymentVoid' and m->>'id'=c->>'paymentId'))
 ) then raise exception 'TRANSFER_GOODS_PAYMENT_LINKED'; end if;
 if kind is null or kind not in ('branchTransferSend','branchTransferAccept') then
  return private.apply_store_command_before_goods_payment(s,c,op,stamp,is_admin);
 end if;
 if is_admin is not true then raise exception 'ADMIN_REQUIRED'; end if;
 branch:=(private.store_member()).org_id;
 if kind='branchTransferSend' and branch=osh then c:=c||'{"onCredit":false}'::jsonb; end if;
 result:=private.apply_store_command_before_goods_payment(s,c,op,stamp,is_admin);

 if kind='branchTransferAccept' and branch=kara then
  select body into strict envelope from private.branch_transfer_inbox where id=c->>'transferId' and org_id=branch;
  if envelope->>'from'=osh::text and envelope ? 'goodsCredit'
    and private.crm_number(envelope->'goodsCredit',100000000000)>0 then
   return private.open_branch_goods_debt(result,op,stamp,osh,'payable',(envelope->>'goodsCredit')::bigint,
    'Разница по передаче '||(envelope->>'number'));
  end if;
  return result;
 end if;
 if kind<>'branchTransferSend' or branch is distinct from osh then return result; end if;

 select body into strict envelope from private.branch_transfer_outbox where id=op and org_id=branch;
 if envelope ? 'returnOf' then
  select body->'lines' into strict original_lines from private.branch_transfer_inbox
  where id=envelope->>'returnOf' and org_id=osh and accepted_at is not null;
  select count(*),coalesce(sum(private.crm_number(original.value->'cost',100000000000)::numeric*(returned.value->>'qty')::numeric),0)
  into matched,charge
  from jsonb_array_elements(envelope->'lines') returned
  join jsonb_array_elements(original_lines) original on original.value->>'productId'=returned.value->>'originalProductId';
  if matched<>jsonb_array_length(envelope->'lines') then raise exception 'TRANSFER_RETURN_UNAVAILABLE'; end if;
 else
  select coalesce(sum((line->>'transferUnitPrice')::numeric*(line->>'qty')::numeric),0)
  into charge from jsonb_array_elements(envelope->'lines') line;
 end if;
 if charge>100000000000 then raise exception 'INVALID_TRANSFER_PRICE'; end if;
 balance:=charge::bigint;
 document_label:='Оплата товаром · '||(envelope->>'number');
 for entry in
  with origins as (
   select m.value->>'debtId' as id,min((m.value->>'at')::timestamptz) as started
   from jsonb_array_elements(result->'movements') m
   where m.value->>'kind' in ('purchase','opening') and not coalesce((m.value->>'voided')::boolean,false)
   group by 1
  )
  select d.value,d.ordinality,(d.value->>'total')::bigint-(d.value->>'paid')::bigint as remaining
  from jsonb_array_elements(result->'debts') with ordinality d
  left join origins on origins.id=d.value->>'id'
  where d.value->>'side'='payable' and d.value->>'branchPeerId'=kara::text
   and (d.value->>'total')::bigint>(d.value->>'paid')::bigint
  order by origins.started nulls last,d.value->>'due',d.value->>'id' collate "C"
 loop
  exit when balance<=0;
  part:=least(balance,entry.remaining);
  position:=entry.ordinality-1;
  result:=jsonb_set(result,array['debts',position::text,'paid'],to_jsonb((entry.value->>'paid')::bigint+part));
  result:=jsonb_set(result,'{movements}',result->'movements'||jsonb_build_array(jsonb_build_object(
   'id',op||'/goods/'||entry.ordinality,'at',stamp,'title',document_label,'kind','payment','category','Межфилиальная передача',
   'debtId',entry.value->>'id','side','payable','amount',part,'cash',0,'revenue',0,'cogs',0,'expense',0,
   'goodsTransferId',op,'goodsPayment',true,'paymentGroupId',op||'/goods')));
  balance:=balance-part;
 end loop;
 paid_goods:=charge::bigint-balance;
 if balance>0 then
  result:=private.open_branch_goods_debt(result,op,stamp,kara,'receivable',balance,'Разница по передаче '||(envelope->>'number'));
 end if;
 update private.branch_transfer_outbox
 set body=body||jsonb_build_object('goodsPaid',paid_goods,'goodsCredit',balance)
 where id=op and org_id=branch;
 return result;
end $$;

revoke all on function private.open_branch_goods_debt(jsonb,text,timestamptz,uuid,text,bigint,text),
 private.reverse_branch_goods_payment(jsonb,text,timestamptz),
 private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
 private.apply_store_command_before_goods_payment(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;

do $$
declare
 options_sql text:=pg_get_functiondef('private.branch_transfer_return_options(jsonb,uuid,text)'::regprocedure);
 options_marker text:=$key$sent.line->'transferUnitPrice' as "transferUnitPrice",$key$;
 cancel_sql text:=pg_get_functiondef('public.branch_transfer_cancel_finish(text,text)'::regprocedure);
 cancel_marker text:=$key$ update private.branch_transfer_outbox set cancelled_at=stamp where id=p_id and org_id=member.org_id;$key$;
 history_sql text:=pg_get_functiondef('public.branch_transfer_history(text,integer)'::regprocedure);
 incoming_sql text:=pg_get_functiondef('public.branch_transfer_incoming()'::regprocedure);
 marker text:=$key$'onCredit',body->'onCredit'$key$;
 inbound_marker text:=$key$'onCredit',t.body->'onCredit'$key$;
begin
 if strpos(options_sql,options_marker)=0 or strpos(cancel_sql,cancel_marker)=0 or strpos(history_sql,marker)=0 or strpos(incoming_sql,inbound_marker)=0 then
  raise exception 'TRANSFER_GOODS_PAYMENT_MARKER_NOT_FOUND';
 end if;
 execute replace(options_sql,options_marker,options_marker||$key$sent.line->'cost' as "settlementUnitCost",$key$);
 execute replace(cancel_sql,cancel_marker,E' updated:=private.reverse_branch_goods_payment(updated,p_id,stamp);\n'||cancel_marker);
 execute replace(history_sql,marker,$key$'goodsPaid',body->'goodsPaid','goodsCredit',body->'goodsCredit',$key$||marker);
 execute replace(incoming_sql,inbound_marker,$key$'goodsPaid',t.body->'goodsPaid','goodsCredit',t.body->'goodsCredit',$key$||inbound_marker);
end $$;
