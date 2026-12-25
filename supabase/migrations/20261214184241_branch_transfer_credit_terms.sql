-- Keep credit terms in the signed transfer body. Only acceptance creates a payable.
alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_transfer_credit;

-- Extend the existing account payment allocation to recognize branch accounts.
do $$
declare
 definition text:=pg_get_functiondef('private.apply_store_command_before_transfer_credit(jsonb,jsonb,text,timestamptz,boolean)'::regprocedure);
 supplier_key text:=$key$when nullif(value->>'supplierId','') is not null then 'supplier:'||(value->>'supplierId')$key$;
 branch_key text:=$key$when nullif(value->>'branchPeerId','') is not null then 'branch:'||(value->>'branchPeerId')$key$;
begin
 if strpos(definition,supplier_key)=0 then
  raise exception 'ACCOUNT_PAYMENT_BRANCH_KEY_NOT_FOUND';
 end if;
 execute replace(definition,supplier_key,branch_key||E'\n      '||supplier_key);
end $$;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare
 kind text:=c->>'type';
 result jsonb;
 transfer_body jsonb;
 movement jsonb;
 movement_index integer;
 on_credit boolean;
 peer_id text;
 peer_name text;
 credit_total bigint;
 debt_id text:=op||'-branch-debt';
begin
 if coalesce(s->'processed' ? op,false) then
  return private.apply_store_command_before_transfer_credit(s,c,op,stamp,is_admin);
 end if;

 if kind in ('debtUpdate','debtVoid') and exists(
  select 1 from jsonb_array_elements(s->'debts') as debt
  where debt->>'id'=c->>'debtId' and debt ? 'branchPeerId'
 ) then raise exception 'TRANSFER_DEBT_LINKED'; end if;

 if kind='branchTransferSend' and c ? 'onCredit' and jsonb_typeof(c->'onCredit')<>'boolean' then
  raise exception 'INVALID_TRANSFER_CREDIT';
 end if;

 result:=private.apply_store_command_before_transfer_credit(s,c,op,stamp,is_admin);
 if kind is null or kind not in ('branchTransferSend','branchTransferAccept') then return result; end if;

 if kind='branchTransferSend' then
  on_credit:=coalesce(c->'onCredit'='true'::jsonb,false);
  update private.branch_transfer_outbox
  set body=jsonb_set(body,'{onCredit}',to_jsonb(on_credit))
  where id=op and org_id=(private.store_member()).org_id
  returning body into strict transfer_body;
  peer_id:=transfer_body->>'to';
 else
  select body into strict transfer_body from private.branch_transfer_inbox
  where id=c->>'transferId' and org_id=(private.store_member()).org_id;
  on_credit:=coalesce(transfer_body->'onCredit'='true'::jsonb,false);
  peer_id:=transfer_body->>'from';
 end if;

 select value,ordinality::integer-1 into strict movement,movement_index
 from jsonb_array_elements(result->'movements') with ordinality
 where value->>'id'=op and value->>'stockDocument'=kind;
 peer_name:=case peer_id
  when '815acd79-6c54-498a-b394-f9aa9bdbc67a' then 'Mobipart Ош'
  else 'Кара-Суу'
 end;
 movement:=movement||jsonb_build_object('title',
  case kind when 'branchTransferSend' then 'Передача · ' else 'Приёмка · ' end||peer_name);

 if on_credit then
  select case when count(*)=count(line->'transferUnitPrice') then
   sum((line->>'transferUnitPrice')::numeric*(line->>'qty')::numeric) end
  into credit_total from jsonb_array_elements(movement->'lines') as line;
  if credit_total is null or credit_total<=0 or credit_total>100000000000 then
   raise exception 'INVALID_TRANSFER_CREDIT';
  end if;
  if kind='branchTransferAccept' then
   movement:=movement||jsonb_build_object('debtId',debt_id,'side','payable','amount',credit_total);
   result:=jsonb_set(result,'{debts}',coalesce(result->'debts','[]'::jsonb)||jsonb_build_array(jsonb_build_object(
    'id',debt_id,'branchPeerId',peer_id,'contactId','','customerName',peer_name,'side','payable',
    'total',credit_total,'paid',0,'due',(stamp at time zone 'Asia/Bishkek')::date,'paused',true,
    'source',movement->>'documentNumber'
   )));
  end if;
 end if;
 return jsonb_set(result,array['movements',movement_index::text],movement);
end $$;

revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
 private.apply_store_command_before_transfer_credit(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;



create or replace function public.branch_transfer_incoming() returns jsonb
language plpgsql security definer set search_path='' as $$
declare member public.memberships;
begin
 member:=private.store_member();
 if private.branch_transfer_peer(member.org_id) is null then raise exception 'INVALID_TRANSFER_DESTINATION'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object(
  'id',t.id,'number',t.body->>'number','at',t.body->>'at','from',t.body->>'from',
  'onCredit',t.body->'onCredit'='true'::jsonb,'lines',private.transfer_history_lines(t.body)
 ) order by t.body->>'at') from private.branch_transfer_inbox t
 where t.org_id=member.org_id and t.accepted_at is null and t.cancelled_at is null),'[]'::jsonb);
end $$;

create or replace function public.branch_transfer_history(p_direction text,p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare member public.memberships; rows jsonb; check_ids jsonb; request text;
begin
 member:=private.store_member();
 if member.role not in ('OWNER','MANAGER') then raise exception 'ADMIN_REQUIRED'; end if;
 if p_offset is null or p_offset<0 or p_direction is null or p_direction not in ('incoming','outgoing') then
  raise exception 'INVALID_TRANSFER_HISTORY';
 end if;
 if p_direction='incoming' then
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'number',body->>'number','at',body->>'at',
   'acceptedAt',accepted_at,'cancelledAt',cancelled_at,'onCredit',body->'onCredit'='true'::jsonb,'lines',private.transfer_history_lines(body))
   order by body->>'at' desc,id desc),'[]'::jsonb) into rows
  from (select * from private.branch_transfer_inbox where org_id=member.org_id
   order by body->>'at' desc,id desc offset p_offset limit 21) t;
 else
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'number',body->>'number','at',body->>'at',
   'delivered',delivered,'cancelledAt',cancelled_at,'onCredit',body->'onCredit'='true'::jsonb,'lines',private.transfer_history_lines(body))
   order by body->>'at' desc,id desc),'[]'::jsonb),
   jsonb_agg(id) filter (where cancelled_at is null)
  into rows,check_ids
  from (select * from private.branch_transfer_outbox where org_id=member.org_id
   order by body->>'at' desc,id desc offset p_offset limit 21) t;
  if check_ids is not null then
   request:=jsonb_build_object('ids',check_ids,'from',member.org_id,'to',private.branch_transfer_peer(member.org_id))::text;
   return jsonb_build_object('rows',rows,'check',jsonb_build_object('body',request,
    'signature',private.sign_branch_transfer('history:'||request)));
  end if;
 end if;
 return jsonb_build_object('rows',rows);
end $$;
