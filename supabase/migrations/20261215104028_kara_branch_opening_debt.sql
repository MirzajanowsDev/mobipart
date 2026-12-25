create function public.branch_debt_opening_ticket(p_id uuid,p_amount bigint,p_note text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare member public.memberships; ticket text;
begin
 member:=private.store_member();
 if auth.uid() is null or member.role is null or member.role not in ('OWNER','MANAGER')
  or member.org_id is distinct from 'ff283a62-e04d-4832-8388-3a97bb69c009'::uuid then
  raise exception 'ADMIN_REQUIRED';
 end if;
 if p_id is null or p_amount is null or p_amount not between 1 and 99999999999
  or length(coalesce(p_note,''))>200 then raise exception 'INVALID_BRANCH_OPENING_DEBT'; end if;
 ticket:=jsonb_build_object('from',member.org_id,'to','815acd79-6c54-498a-b394-f9aa9bdbc67a',
  'id',p_id,'amount',p_amount,'note',btrim(coalesce(p_note,'')),
  'until',extract(epoch from statement_timestamp()+interval '2 minutes')::bigint)::text;
 return jsonb_build_object('body',ticket,'signature',private.sign_branch_transfer('opening-debt:'||ticket));
end $$;

create function public.branch_debt_opening_peer(p_body text,p_signature text)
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
 note:=request->>'note';
 if op is null or amount<=0 or length(coalesce(note,''))>200 then raise exception 'INVALID_BRANCH_OPENING_DEBT'; end if;

 -- Use the same locking order as regular store commands.
 perform 1 from public.organizations where id=osh for update;
 select s.payload into next_payload from public.store_crm_snapshots s where s.org_id=osh for update;
 if next_payload is null then raise exception 'STORE_NOT_INITIALIZED'; end if;
 if coalesce(next_payload->'processed' ? op,false) or exists (
  select 1 from jsonb_array_elements(next_payload->'movements') m where m->>'id'=op||'-goods-debt'
 ) then return true; end if;
 stamp:=clock_timestamp();
 next_payload:=private.open_branch_goods_debt(next_payload,op,stamp,kara,'payable',amount,'Начальный долг перед Кара-Суу');
 if note<>'' then
  next_payload:=jsonb_set(next_payload,array['movements',(jsonb_array_length(next_payload->'movements')-1)::text,'paymentNote'],to_jsonb(note),true);
 end if;
 next_payload:=jsonb_set(next_payload,'{processed}',coalesce(next_payload->'processed','[]'::jsonb)||to_jsonb(op));
 update public.store_crm_snapshots s set payload=next_payload,updated_at=stamp where s.org_id=osh;
 return true;
end $$;

revoke all on function public.branch_debt_opening_ticket(uuid,bigint,text),public.branch_debt_opening_peer(text,text) from public,anon,authenticated;
grant execute on function public.branch_debt_opening_ticket(uuid,bigint,text) to authenticated;
grant execute on function public.branch_debt_opening_peer(text,text) to anon;
