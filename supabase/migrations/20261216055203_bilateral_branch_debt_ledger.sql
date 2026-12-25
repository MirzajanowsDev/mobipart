create or replace function public.branch_debt_opening_ticket(p_id uuid,p_amount bigint,p_note text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare member public.memberships; ticket text;
begin
 member:=private.store_member();
 if auth.uid() is null or member.role is null or member.role not in ('OWNER','MANAGER')
  or private.branch_transfer_peer(member.org_id) is null then
  raise exception 'ADMIN_REQUIRED';
 end if;
 if p_id is null or p_amount is null or p_amount not between 1 and 99999999999
  or length(coalesce(p_note,''))>200 then raise exception 'INVALID_BRANCH_OPENING_DEBT'; end if;
 ticket:=jsonb_build_object('from',member.org_id,'to',private.branch_transfer_peer(member.org_id),
  'id',p_id,'amount',p_amount,'note',btrim(coalesce(p_note,'')),
  'until',extract(epoch from statement_timestamp()+interval '2 minutes')::bigint)::text;
 return jsonb_build_object('body',ticket,'signature',private.sign_branch_transfer('opening-debt:'||ticket));
end $$;

create or replace function public.branch_debt_opening_peer(p_body text,p_signature text)
returns boolean language plpgsql security definer set search_path='' as $$
declare
 source_branch uuid; target_branch uuid;
 request jsonb; next_payload jsonb; op text; amount bigint; note text; stamp timestamptz;
begin
 if p_body is null or length(p_body)>4096
  or private.transfer_status_signature_valid('opening-debt:',p_body,p_signature) is not true then
  raise exception 'INVALID_TRANSFER_SIGNATURE';
 end if;
 request:=p_body::jsonb;
 source_branch:=(request->>'from')::uuid;
 target_branch:=private.branch_transfer_peer(source_branch);
 if target_branch is null or request->>'to' is distinct from target_branch::text
  or ((request->>'until')::bigint between extract(epoch from statement_timestamp())
   and extract(epoch from statement_timestamp())+180) is not true then
  raise exception 'INVALID_TRANSFER_DESTINATION';
 end if;
 op:=(case when source_branch='ff283a62-e04d-4832-8388-3a97bb69c009'::uuid then 'kara-opening:' else 'osh-opening:' end)||(request->>'id')::uuid::text;
 amount:=private.crm_number(request->'amount',99999999999);
 note:=btrim(coalesce(request->>'note',''));
 if op is null or amount<=0 or length(note)>200 then raise exception 'INVALID_BRANCH_OPENING_DEBT'; end if;

 perform 1 from public.organizations where id=target_branch for update;
 select s.payload into next_payload from public.store_crm_snapshots s where s.org_id=target_branch for update;
 if next_payload is null then raise exception 'STORE_NOT_INITIALIZED'; end if;
 if coalesce(next_payload->'processed' ? op,false)
  or coalesce(next_payload->'branchDebtRequests' ? op,false)
  or exists(select 1 from jsonb_array_elements(next_payload->'movements') m where m->>'id'=op||'-goods-debt')
 then return true; end if;
 stamp:=clock_timestamp();
 next_payload:=jsonb_set(next_payload,'{branchDebtRequests}',coalesce(next_payload->'branchDebtRequests','{}')||
  jsonb_build_object(op,jsonb_build_object('id',op,'kind','opening','amount',amount,'note',note,'at',stamp)));
 update public.store_crm_snapshots s set payload=next_payload,updated_at=stamp where s.org_id=target_branch;
 return true;
end $$;

create or replace function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare
 branch uuid; creditor uuid; creditor_name text;
 kind text:=c->>'type'; request_id text:=c->>'requestId'; request jsonb;
 amount bigint; unpaid bigint; movement_index integer; note text;
begin
 if kind not in ('branchDebtOpening','branchDebtOpeningAccept','branchDebtPaymentRequest','accountPayment','accountPaymentVoid',
  'payment','paymentUpdate','paymentVoid','debtUpdate','debtVoid') or kind is null then
  return private.apply_store_command_before_branch_debt_confirmation(s,c,op,stamp,is_admin);
 end if;
 if coalesce(s->'processed' ? op,false) then return s; end if;
 branch:=(private.store_member()).org_id;
 creditor:=private.branch_transfer_peer(branch);
 if creditor is null then
  if kind in ('branchDebtOpeningAccept','branchDebtPaymentRequest') then raise exception 'ADMIN_REQUIRED'; end if;
  return private.apply_store_command_before_branch_debt_confirmation(s,c,op,stamp,is_admin);
 end if;

 creditor_name:=case when creditor='ff283a62-e04d-4832-8388-3a97bb69c009'::uuid then 'Кара-Суу' else 'Mobipart Ош' end;
 if kind='branchDebtOpening' or
  (kind='accountPayment' and c->>'accountId'='payable:branch:'||creditor::text) or exists(
   select 1 from jsonb_array_elements(s->'debts') d
   where d->>'branchPeerId'=creditor::text and d->>'side'='payable' and (
    (kind in ('payment','debtUpdate','debtVoid') and d->>'id'=c->>'debtId') or
    (kind in ('paymentUpdate','paymentVoid','accountPaymentVoid') and exists(
     select 1 from jsonb_array_elements(s->'movements') m
     where m->>'debtId'=d->>'id' and (
      (kind='accountPaymentVoid' and m->>'paymentGroupId'=c->>'groupId') or
      (kind in ('paymentUpdate','paymentVoid') and m->>'id'=c->>'paymentId')
     )
    ))
   )
  ) then raise exception 'BRANCH_DEBT_REQUIRES_CONFIRMATION'; end if;

 if kind not in ('branchDebtOpeningAccept','branchDebtPaymentRequest') then
  return private.apply_store_command_before_branch_debt_confirmation(s,c,op,stamp,is_admin);
 end if;
 if is_admin is not true then raise exception 'ADMIN_REQUIRED'; end if;
 if op is null or length(op) not between 1 and 128 then raise exception 'INVALID_COMMAND'; end if;

 if kind='branchDebtOpeningAccept' then
  request:=s->'branchDebtRequests'->request_id;
  if request->>'kind' is distinct from 'opening' then raise exception 'BRANCH_DEBT_REQUEST_UNAVAILABLE'; end if;
  amount:=private.crm_number(request->'amount',99999999999);
  s:=private.open_branch_goods_debt(s,request_id,stamp,creditor,'payable',amount,'Начальный долг перед '||creditor_name);
  movement_index:=jsonb_array_length(s->'movements')-1;
  note:=request->>'note';
  if note<>'' then s:=jsonb_set(s,array['movements',movement_index::text,'paymentNote'],to_jsonb(note),true); end if;
  s:=jsonb_set(s,'{branchDebtRequests}',(s->'branchDebtRequests')-request_id);
  s:=jsonb_set(s,'{processed}',coalesce(s->'processed','[]')||to_jsonb(request_id));
 else
  amount:=private.crm_number(c->'amount',100000000000);
  note:=btrim(coalesce(c->>'note',''));
  if amount<=0 or length(note)>200 or coalesce(c->>'paymentMethod','') not in ('cash','transfer') then
   raise exception 'INVALID_ACCOUNT_PAYMENT';
  end if;
  select coalesce(sum(greatest(0,(d->>'total')::bigint-(d->>'paid')::bigint)),0) into unpaid
  from jsonb_array_elements(s->'debts') d where d->>'branchPeerId'=creditor::text and d->>'side'='payable';
  if amount>unpaid then raise exception 'OVERPAYMENT'; end if;
  s:=jsonb_set(s,'{branchDebtRequests}',coalesce(s->'branchDebtRequests','{}')||jsonb_build_object(op,
   jsonb_build_object('id',op,'kind','payment','amount',amount,'note',note,'at',stamp,'paymentMethod',c->>'paymentMethod')));
 end if;
 return jsonb_set(s,'{processed}',coalesce(s->'processed','[]')||to_jsonb(op));
end $$;

create or replace function public.branch_debt_payment_ticket(p_id uuid,p_request_id uuid,p_accept boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare member public.memberships; ticket text;
begin
 member:=private.store_member();
 if auth.uid() is null or member.role is null or member.role not in ('OWNER','MANAGER')
  or private.branch_transfer_peer(member.org_id) is null then
  raise exception 'ADMIN_REQUIRED';
 end if;
 if p_id is null or p_request_id is null or p_accept is null then raise exception 'INVALID_COMMAND'; end if;
 ticket:=jsonb_build_object('from',member.org_id,'to',private.branch_transfer_peer(member.org_id),
  'id',p_id,'requestId',p_request_id,'accept',p_accept,
  'until',extract(epoch from statement_timestamp()+interval '2 minutes')::bigint)::text;
 return jsonb_build_object('body',ticket,'signature',private.sign_branch_transfer('debt-payment:'||ticket));
end $$;

create or replace function public.branch_debt_payment_peer(p_body text,p_signature text)
returns boolean language plpgsql security definer set search_path='' as $$
declare
 source_branch uuid; target_branch uuid;
 envelope jsonb; next_payload jsonb; request jsonb; op text; request_id text; stamp timestamptz;
begin
 if p_body is null or length(p_body)>4096
  or private.transfer_status_signature_valid('debt-payment:',p_body,p_signature) is not true then
  raise exception 'INVALID_TRANSFER_SIGNATURE';
 end if;
 envelope:=p_body::jsonb;
 source_branch:=(envelope->>'from')::uuid;
 target_branch:=private.branch_transfer_peer(source_branch);
 if target_branch is null or envelope->>'to' is distinct from target_branch::text
  or ((envelope->>'until')::bigint between extract(epoch from statement_timestamp())
   and extract(epoch from statement_timestamp())+180) is not true then
  raise exception 'INVALID_TRANSFER_DESTINATION';
 end if;
 op:=(case when source_branch='ff283a62-e04d-4832-8388-3a97bb69c009'::uuid then 'kara-payment:' else 'osh-payment:' end)||(envelope->>'id')::uuid::text;
 request_id:=(envelope->>'requestId')::uuid::text;
 if op is null or request_id is null or jsonb_typeof(envelope->'accept') is distinct from 'boolean' then
  raise exception 'INVALID_COMMAND';
 end if;
 perform 1 from public.organizations where id=target_branch for update;
 select s.payload into next_payload from public.store_crm_snapshots s where s.org_id=target_branch for update;
 if next_payload is null then raise exception 'STORE_NOT_INITIALIZED'; end if;
 if coalesce(next_payload->'processed' ? op,false) then return true; end if;
 request:=next_payload->'branchDebtRequests'->request_id;
 if request->>'kind' is distinct from 'payment' then raise exception 'BRANCH_DEBT_REQUEST_UNAVAILABLE'; end if;
 stamp:=clock_timestamp();
 if envelope->'accept'='true'::jsonb then
  next_payload:=private.apply_store_command_before_transfer_credit(next_payload,
   jsonb_build_object('type','accountPayment','accountId','payable:branch:'||source_branch::text,'amount',request->'amount',
    'note',request->>'note','paymentMethod',request->>'paymentMethod'),op,stamp,true);
 else
  next_payload:=jsonb_set(next_payload,'{processed}',coalesce(next_payload->'processed','[]')||to_jsonb(op));
 end if;
 next_payload:=jsonb_set(next_payload,'{branchDebtRequests}',(next_payload->'branchDebtRequests')-request_id);
 update public.store_crm_snapshots s set payload=next_payload,updated_at=stamp where s.org_id=target_branch;
 return true;
end $$;

create or replace function public.branch_balance_ticket() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare member public.memberships; ticket text;
begin
 member:=private.store_member();
 if auth.uid() is null or member.role is null or member.role not in ('OWNER','MANAGER')
  or private.branch_transfer_peer(member.org_id) is null then
  raise exception 'ADMIN_REQUIRED';
 end if;
 ticket:=jsonb_build_object('from',member.org_id,'to',private.branch_transfer_peer(member.org_id),
  'until',extract(epoch from statement_timestamp()+interval '2 minutes')::bigint)::text;
 return jsonb_build_object('body',ticket,'signature',private.sign_branch_transfer('balance:'||ticket));
end $$;

create or replace function public.branch_balance_peer(p_body text,p_signature text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 request jsonb; source_branch uuid; target_branch uuid; snapshot jsonb;
 remaining bigint; open_debts jsonb; ledger_debts jsonb; movements jsonb; requests jsonb;
begin
 if p_body is null or length(p_body)>4096
  or private.transfer_status_signature_valid('balance:',p_body,p_signature) is not true then
  raise exception 'INVALID_TRANSFER_SIGNATURE';
 end if;
 request:=p_body::jsonb;
 source_branch:=(request->>'from')::uuid;
 target_branch:=private.branch_transfer_peer(source_branch);
 if target_branch is null or request->>'to' is distinct from target_branch::text
  or ((request->>'until')::bigint between extract(epoch from statement_timestamp())
   and extract(epoch from statement_timestamp())+180) is not true then
  raise exception 'INVALID_TRANSFER_DESTINATION';
 end if;
 select s.payload into snapshot from public.store_crm_snapshots s where s.org_id=target_branch;
 if snapshot is null then raise exception 'STORE_NOT_INITIALIZED'; end if;

 with debts as (
  select d->>'id' as id,d->>'due' as due,(d->>'total')::bigint-(d->>'paid')::bigint as balance,
   jsonb_build_object('id',d->>'id','source',d->>'source','due',d->>'due','total',d->'total','paid',d->'paid') as debt
  from jsonb_array_elements(snapshot->'debts') d
  where d->>'branchPeerId'=source_branch::text and d->>'side'='payable'
 )
 select coalesce(sum(balance),0),
  coalesce(jsonb_agg(debt order by due,id) filter(where balance>0),'[]'::jsonb),
  coalesce(jsonb_agg(debt order by due,id),'[]'::jsonb)
 into remaining,open_debts,ledger_debts from debts;

 select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
  'id',m->>'id','at',m->>'at','kind',m->>'kind','title',m->>'title','debtId',m->>'debtId',
  'documentNumber',m->>'documentNumber','amount',m->'amount','cash',m->'cash','revenue',m->'revenue',
  'debtReduction',m->'debtReduction','goodsTransferId',m->>'goodsTransferId','goodsPayment',m->'goodsPayment',
  'paymentGroupId',m->>'paymentGroupId','paymentMethod',m->>'paymentMethod','paymentNote',m->>'paymentNote',
  'voided',m->'voided','cogs',0,'expense',0,'category','Межфилиальный долг'
 )) order by v.position),'[]'::jsonb) into movements
 from jsonb_array_elements(snapshot->'movements') with ordinality v(m,position)
 join jsonb_array_elements(ledger_debts) d on d->>'id'=m->>'debtId'
 where m->>'kind' in ('opening','purchase','payment','return','sale');

 select coalesce(jsonb_agg(q.value order by q.value->>'at'),'[]'::jsonb) into requests
 from jsonb_each(coalesce(snapshot->'branchDebtRequests','{}')) q;
 return jsonb_build_object('remaining',remaining,'debts',open_debts,'ledgerDebts',ledger_debts,'movements',movements,'requests',requests);
end $$;
