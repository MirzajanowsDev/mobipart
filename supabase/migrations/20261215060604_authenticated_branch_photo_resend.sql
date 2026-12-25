-- The sending branch uploads its own photos under the same signed delivery protocol.
drop function public.branch_transfer_recovery_sources(text,text);
drop function public.branch_transfer_recovery_ticket(text);

create function public.branch_transfer_photo_resend_plan(p_id text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare member public.memberships; result jsonb;
begin
 member:=private.store_member();
 if member.role not in ('OWNER','MANAGER') then raise exception 'ADMIN_REQUIRED'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('position',line.position,'uri','storage://'||o.name) order by line.position),'[]'::jsonb)
 into result
 from private.branch_transfer_outbox t
 left join public.store_crm_snapshots s on s.org_id=t.org_id
 cross join lateral jsonb_array_elements(t.body->'lines') with ordinality line(value,position)
 left join lateral jsonb_array_elements(s.payload->'products') p(value) on p.value->>'id'=line.value->>'productId'
 join storage.objects o on o.bucket_id='product-photos'
  and o.name=substring(coalesce(line.value->>'photoUri',p.value->>'photoUri') from 11)
  and o.name like member.org_id::text||'/%'
  and coalesce(line.value->>'photoUri',p.value->>'photoUri') like 'storage://%'
 where t.id=p_id and t.org_id=member.org_id and t.cancelled_at is null;
 return result;
end $$;

create function public.branch_transfer_photo_resend_sign(p_id text,p_position integer,p_digest text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare member public.memberships; body text;
begin
 member:=private.store_member();
 if member.role not in ('OWNER','MANAGER') then raise exception 'ADMIN_REQUIRED'; end if;
 if p_position is null or p_position not between 1 and 100 or not coalesce(p_digest ~ '^[0-9a-f]{64}$',false) then
  raise exception 'INVALID_PHOTO';
 end if;
 if not exists(select 1 from jsonb_array_elements(public.branch_transfer_photo_resend_plan(p_id)) p
  where (p->>'position')::integer=p_position) then raise exception 'TRANSFER_UNAVAILABLE'; end if;
 select jsonb_build_object('id',t.id,'from',t.org_id,'to',t.body->>'to','position',p_position,'digest',p_digest,
  'until',extract(epoch from statement_timestamp()+interval '5 minutes')::bigint)::text into body
 from private.branch_transfer_outbox t where t.id=p_id and t.org_id=member.org_id and t.cancelled_at is null;
 if body is null then raise exception 'TRANSFER_UNAVAILABLE'; end if;
 return jsonb_build_object('body',body,'signature',private.sign_branch_transfer('photo-resend:'||body));
end $$;

create or replace function public.branch_transfer_photo_deliver(p_body text,p_signature text,p_jpeg text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare req jsonb; target uuid; position_number int; photo bytea; receiver private.branch_transfer_inbox; resend boolean;
begin
 if length(p_body)>4096 then raise exception 'INVALID_TRANSFER_SIGNATURE'; end if;
 resend:=private.transfer_status_signature_valid('photo-resend:',p_body,p_signature);
 if not resend and not private.transfer_status_signature_valid('photo:',p_body,p_signature) then
  raise exception 'INVALID_TRANSFER_SIGNATURE';
 end if;
 req:=p_body::jsonb;
 if resend and not coalesce((req->>'until')::bigint between extract(epoch from statement_timestamp()) and extract(epoch from statement_timestamp())+360,false) then
  raise exception 'INVALID_TRANSFER_SIGNATURE';
 end if;
 target:=private.branch_transfer_peer((req->>'from')::uuid);
 position_number:=(req->>'position')::int;
 if target is null or req->>'to' is distinct from target::text or position_number is null or position_number not between 1 and 100 then
  raise exception 'INVALID_TRANSFER_DESTINATION';
 end if;
 select * into receiver from private.branch_transfer_inbox t
 where t.id=req->>'id' and t.org_id=target and t.body->>'from'=req->>'from'
  and t.body#>array['lines',(position_number-1)::text] is not null
  and (resend or t.body#>>array['lines',(position_number-1)::text,'photoUri'] like 'storage://'||(req->>'from')||'/%') for update;
 if not found or receiver.cancelled_at is not null then raise exception 'TRANSFER_UNAVAILABLE'; end if;
 if receiver.accepted_at is not null and not resend then return '{}'::jsonb; end if;
 if p_jpeg is null or length(p_jpeg) not between 4 and 13981016
  or encode(extensions.digest(p_jpeg,'sha256'),'hex') is distinct from req->>'digest' then raise exception 'INVALID_PHOTO'; end if;
 photo:=decode(p_jpeg,'base64');
 if octet_length(photo)>10485760 or substring(photo for 2)<>decode('ffd8','hex') then raise exception 'INVALID_PHOTO'; end if;
 insert into private.branch_transfer_photos(transfer_id,position,jpeg) values(receiver.id,position_number,photo) on conflict do nothing;
 return '{}'::jsonb;
end $$;

create function public.branch_transfer_resend_data(p_id text,p_position integer default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare member public.memberships; result jsonb;
begin
 member:=private.store_member();
 if member.role not in ('OWNER','MANAGER') then raise exception 'ADMIN_REQUIRED'; end if;
 if not exists(select 1 from private.branch_transfer_inbox t where t.id=p_id and t.org_id=member.org_id and t.cancelled_at is null) then
  raise exception 'TRANSFER_UNAVAILABLE';
 end if;
 if p_position is null then
  select coalesce(jsonb_agg(p.position order by p.position),'[]'::jsonb) into result
  from private.branch_transfer_photos p where p.transfer_id=p_id;
 else
  select to_jsonb(replace(encode(p.jpeg,'base64'),E'\n','')) into result
  from private.branch_transfer_photos p where p.transfer_id=p_id and p.position=p_position;
  if result is null then raise exception 'TRANSFER_PHOTOS_PENDING'; end if;
 end if;
 return result;
end $$;

-- The transfer table stores temporary images only. Successfully restored photos live in private Storage.
do $$
declare
 definition text:=pg_get_functiondef('private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)'::regprocedure);
 marker text:=$m$ return jsonb_set(result,'{products}',coalesce(products,'[]'::jsonb));$m$;
 cleanup text:=$m$ if kind='branchTransferRestoreDetails' and c->'restorePhotos'='true'::jsonb then
  delete from private.branch_transfer_photos p where p.transfer_id=c->>'transferId'
   and exists(select 1 from storage.objects o where o.bucket_id='product-photos'
    and o.name=branch::text||'/branch-transfer/'||p.transfer_id||'/'||p.position::text||'.jpg');
 end if;
$m$;
begin
 if strpos(definition,marker)=0 then raise exception 'TRANSFER_PHOTO_RESTORE_MARKER_NOT_FOUND'; end if;
 execute replace(definition,marker,cleanup||marker);
end $$;

revoke all on function public.branch_transfer_photo_resend_plan(text),public.branch_transfer_photo_resend_sign(text,integer,text),
 public.branch_transfer_resend_data(text,integer) from public,anon,authenticated;
grant execute on function public.branch_transfer_photo_resend_plan(text),public.branch_transfer_photo_resend_sign(text,integer,text),
 public.branch_transfer_resend_data(text,integer) to authenticated;
