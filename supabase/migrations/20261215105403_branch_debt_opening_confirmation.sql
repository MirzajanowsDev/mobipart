-- Opening balances and cash settlements are confirmed by the receiving branch.
create or replace function public.branch_debt_opening_peer(p_body text,p_signature text)
returns boolean language plpgsql security definer set search_path='' as $$
declare
 kara constant uuid:='ff283a62-e04d-4832-8388-3a97bb69c009';
 osh constant uuid:='815acd79-6c54-498a-b394-f9aa9bdbc67a';
 request jsonb; next_payload jsonb; op text; amount bigint; note text; stamp timestamptz;
begin
 if p_body is null or length(p_body)>4096
  or private.transfer_status_signature_valid('opening-debt:',p_body,p_signature) is not true then
  raise exception 'INVALID_TRANSFER_SIGNATURE';
 end if;
 request:=p_body::jsonb;
 if request->>'from' is distinct from kara::text or request->>'to' is distinct from osh::text
  or ((request->>'until')::bigint between extract(epoch from statement_timestamp())
   and extract(epoch from statement_timestamp())+180) is not true then
  raise exception 'INVALID_TRANSFER_DESTINATION';
 end if;
 op:='kara-opening:'||(request->>'id')::uuid::text;
 amount:=private.crm_number(request->'amount',99999999999);
 note:=btrim(coalesce(request->>'note',''));
 if op is null or amount<=0 or length(note)>200 then raise exception 'INVALID_BRANCH_OPENING_DEBT'; end if;

 perform 1 from public.organizations where id=osh for update;
 select s.payload into next_payload from public.store_crm_snapshots s where s.org_id=osh for update;
 if next_payload is null then raise exception 'STORE_NOT_INITIALIZED'; end if;
 if coalesce(next_payload->'processed' ? op,false)
  or coalesce(next_payload->'branchDebtRequests' ? op,false)
  or exists(select 1 from jsonb_array_elements(next_payload->'movements') m where m->>'id'=op||'-goods-debt')
 then return true; end if;
 stamp:=clock_timestamp();
 next_payload:=jsonb_set(next_payload,'{branchDebtRequests}',coalesce(next_payload->'branchDebtRequests','{}')||
  jsonb_build_object(op,jsonb_build_object('id',op,'kind','opening','amount',amount,'note',note,'at',stamp)));
 update public.store_crm_snapshots s set payload=next_payload,updated_at=stamp where s.org_id=osh;
 return true;
end $$;

alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_branch_debt_confirmation;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare
 kara constant uuid:='ff283a62-e04d-4832-8388-3a97bb69c009';
 osh constant uuid:='815acd79-6c54-498a-b394-f9aa9bdbc67a';
 kind text:=c->>'type'; request_id text:=c->>'requestId'; request jsonb;
 amount bigint; unpaid bigint; movement_index integer; note text;
begin
 if kind not in ('branchDebtOpening','branchDebtOpeningAccept','branchDebtPaymentRequest','accountPayment','accountPaymentVoid',
  'payment','paymentUpdate','paymentVoid','debtUpdate','debtVoid') or kind is null then
  return private.apply_store_command_before_branch_debt_confirmation(s,c,op,stamp,is_admin);
 end if;
 if coalesce(s->'processed' ? op,false) then return s; end if;
 if (private.store_member()).org_id is distinct from osh then
  if kind in ('branchDebtOpeningAccept','branchDebtPaymentRequest') then raise exception 'ADMIN_REQUIRED'; end if;
  return private.apply_store_command_before_branch_debt_confirmation(s,c,op,stamp,is_admin);
 end if;

 if kind='branchDebtOpening' or
  (kind='accountPayment' and c->>'accountId'='payable:branch:'||kara::text) or exists(
   select 1 from jsonb_array_elements(s->'debts') d
   where d->>'branchPeerId'=kara::text and d->>'side'='payable' and (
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
  s:=private.open_branch_goods_debt(s,request_id,stamp,kara,'payable',amount,'Начальный долг перед Кара-Суу');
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
  from jsonb_array_elements(s->'debts') d where d->>'branchPeerId'=kara::text and d->>'side'='payable';
  if amount>unpaid then raise exception 'OVERPAYMENT'; end if;
  s:=jsonb_set(s,'{branchDebtRequests}',coalesce(s->'branchDebtRequests','{}')||jsonb_build_object(op,
   jsonb_build_object('id',op,'kind','payment','amount',amount,'note',note,'at',stamp,'paymentMethod',c->>'paymentMethod')));
 end if;
 return jsonb_set(s,'{processed}',coalesce(s->'processed','[]')||to_jsonb(op));
end $$;

create function public.branch_debt_payment_ticket(p_id uuid,p_request_id uuid,p_accept boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare member public.memberships; ticket text;
begin
 member:=private.store_member();
 if auth.uid() is null or member.role is null or member.role not in ('OWNER','MANAGER')
  or member.org_id is distinct from 'ff283a62-e04d-4832-8388-3a97bb69c009'::uuid then
  raise exception 'ADMIN_REQUIRED';
 end if;
 if p_id is null or p_request_id is null or p_accept is null then raise exception 'INVALID_COMMAND'; end if;
 ticket:=jsonb_build_object('from',member.org_id,'to','815acd79-6c54-498a-b394-f9aa9bdbc67a',
  'id',p_id,'requestId',p_request_id,'accept',p_accept,
  'until',extract(epoch from statement_timestamp()+interval '2 minutes')::bigint)::text;
 return jsonb_build_object('body',ticket,'signature',private.sign_branch_transfer('debt-payment:'||ticket));
end $$;

create function public.branch_debt_payment_peer(p_body text,p_signature text)
returns boolean language plpgsql security definer set search_path='' as $$
declare
 kara constant uuid:='ff283a62-e04d-4832-8388-3a97bb69c009';
 osh constant uuid:='815acd79-6c54-498a-b394-f9aa9bdbc67a';
 envelope jsonb; next_payload jsonb; request jsonb; op text; request_id text; stamp timestamptz;
begin
 if p_body is null or length(p_body)>4096
  or private.transfer_status_signature_valid('debt-payment:',p_body,p_signature) is not true then
  raise exception 'INVALID_TRANSFER_SIGNATURE';
 end if;
 envelope:=p_body::jsonb;
 if envelope->>'from' is distinct from kara::text or envelope->>'to' is distinct from osh::text
  or ((envelope->>'until')::bigint between extract(epoch from statement_timestamp())
   and extract(epoch from statement_timestamp())+180) is not true then
  raise exception 'INVALID_TRANSFER_DESTINATION';
 end if;
 op:='kara-payment:'||(envelope->>'id')::uuid::text;
 request_id:=(envelope->>'requestId')::uuid::text;
 if op is null or request_id is null or jsonb_typeof(envelope->'accept') is distinct from 'boolean' then
  raise exception 'INVALID_COMMAND';
 end if;
 perform 1 from public.organizations where id=osh for update;
 select s.payload into next_payload from public.store_crm_snapshots s where s.org_id=osh for update;
 if next_payload is null then raise exception 'STORE_NOT_INITIALIZED'; end if;
 if coalesce(next_payload->'processed' ? op,false) then return true; end if;
 request:=next_payload->'branchDebtRequests'->request_id;
 if request->>'kind' is distinct from 'payment' then raise exception 'BRANCH_DEBT_REQUEST_UNAVAILABLE'; end if;
 stamp:=clock_timestamp();
 if envelope->'accept'='true'::jsonb then
  next_payload:=private.apply_store_command_before_transfer_credit(next_payload,
   jsonb_build_object('type','accountPayment','accountId','payable:branch:'||kara::text,'amount',request->'amount',
    'note',request->>'note','paymentMethod',request->>'paymentMethod'),op,stamp,true);
 else
  next_payload:=jsonb_set(next_payload,'{processed}',coalesce(next_payload->'processed','[]')||to_jsonb(op));
 end if;
 next_payload:=jsonb_set(next_payload,'{branchDebtRequests}',(next_payload->'branchDebtRequests')-request_id);
 update public.store_crm_snapshots s set payload=next_payload,updated_at=stamp where s.org_id=osh;
 return true;
end $$;

create or replace function public.branch_balance_peer(p_body text,p_signature text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare request jsonb; receivable jsonb; requests jsonb;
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
 select coalesce(jsonb_agg(q.value order by q.value->>'at'),'[]'::jsonb) into requests
 from public.store_crm_snapshots s cross join lateral jsonb_each(coalesce(s.payload->'branchDebtRequests','{}')) q
 where s.org_id='815acd79-6c54-498a-b394-f9aa9bdbc67a'::uuid;
 return receivable||jsonb_build_object('requests',requests);
end $$;

alter function private.redact_store_crm_payload(jsonb) rename to redact_store_crm_payload_before_branch_debt_requests;
create function private.redact_store_crm_payload(source jsonb)
returns jsonb language sql stable set search_path='' as $$
 select private.redact_store_crm_payload_before_branch_debt_requests(source-'branchDebtRequests');
$$;

revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
 private.apply_store_command_before_branch_debt_confirmation(jsonb,jsonb,text,timestamptz,boolean),
 private.redact_store_crm_payload(jsonb),private.redact_store_crm_payload_before_branch_debt_requests(jsonb),
 public.branch_debt_payment_ticket(uuid,uuid,boolean),public.branch_debt_payment_peer(text,text) from public,anon,authenticated;
grant execute on function public.branch_debt_payment_ticket(uuid,uuid,boolean) to authenticated;
grant execute on function public.branch_debt_payment_peer(text,text) to anon;
