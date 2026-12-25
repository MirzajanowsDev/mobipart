create table private.branch_transfer_photos (
 transfer_id text not null references private.branch_transfer_inbox(id) on delete cascade,
 position integer not null check(position between 1 and 100),
 jpeg bytea not null,
 primary key(transfer_id,position)
);
alter table private.branch_transfer_photos enable row level security;
revoke all on private.branch_transfer_photos from public,anon,authenticated;

create function public.branch_transfer_photo_sign(p_id text,p_position integer,p_digest text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare member public.memberships; signed_body text;
begin
 member:=private.store_member();
 if member.role not in ('OWNER','MANAGER') then raise exception 'ADMIN_REQUIRED'; end if;
 if p_position is null or p_position not between 1 and 100 or not coalesce(p_digest ~ '^[0-9a-f]{64}$',false) then
  raise exception 'INVALID_PHOTO';
 end if;
 select jsonb_build_object('id',o.id,'from',o.org_id,'to',o.body->>'to','position',p_position,'digest',p_digest)::text
 into signed_body from private.branch_transfer_outbox o
 where o.id=p_id and o.org_id=member.org_id and o.cancelled_at is null and not o.delivered
  and o.body#>>array['lines',(p_position-1)::text,'photoUri'] like 'storage://'||member.org_id::text||'/%';
 if signed_body is null then raise exception 'TRANSFER_UNAVAILABLE'; end if;
 return jsonb_build_object('body',signed_body,'signature',private.sign_branch_transfer('photo:'||signed_body));
end $$;

create function public.branch_transfer_photo_deliver(p_body text,p_signature text,p_jpeg text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare req jsonb; target uuid; position_number int; image bytea; receiver private.branch_transfer_inbox;
begin
 if not private.transfer_status_signature_valid('photo:',p_body,p_signature) then raise exception 'INVALID_TRANSFER_SIGNATURE'; end if;
 req:=p_body::jsonb;
 target:=private.branch_transfer_peer((req->>'from')::uuid);
 position_number:=(req->>'position')::int;
 if target is null or req->>'to' is distinct from target::text or position_number not between 1 and 100 then
  raise exception 'INVALID_TRANSFER_DESTINATION';
 end if;
 select * into receiver from private.branch_transfer_inbox t
 where t.id=req->>'id' and t.org_id=target and t.body->>'from'=req->>'from'
  and t.body#>>array['lines',(position_number-1)::text,'photoUri'] like 'storage://'||(req->>'from')||'/%' for update;
 if not found or receiver.cancelled_at is not null then raise exception 'TRANSFER_UNAVAILABLE'; end if;
 -- A lost acknowledgement can cause a resend after the products were accepted.
 if receiver.accepted_at is not null then return '{}'::jsonb; end if;
 if p_jpeg is null or length(p_jpeg) not between 4 and 13981016
   or encode(extensions.digest(p_jpeg,'sha256'),'hex') is distinct from req->>'digest' then raise exception 'INVALID_PHOTO'; end if;
 image:=decode(p_jpeg,'base64');
 if octet_length(image)>10485760 or substring(image for 2)<>decode('ffd8','hex') then raise exception 'INVALID_PHOTO'; end if;
 insert into private.branch_transfer_photos(transfer_id,position,jpeg) values(receiver.id,position_number,image) on conflict do nothing;
 return '{}'::jsonb;
end $$;

create function public.branch_transfer_photo_data(p_id text,p_position integer default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare member public.memberships; transfer_lines jsonb; encoded text; positions jsonb;
begin
 member:=private.store_member();
 if member.role not in ('OWNER','MANAGER') then raise exception 'ADMIN_REQUIRED'; end if;
 select body->'lines' into transfer_lines from private.branch_transfer_inbox
 where id=p_id and org_id=member.org_id and accepted_at is null and cancelled_at is null;
 if not found then raise exception 'TRANSFER_UNAVAILABLE'; end if;
 if p_position is not null then
  select encode(jpeg,'base64') into encoded from private.branch_transfer_photos
   where transfer_id=p_id and position=p_position;
  if encoded is null then raise exception 'TRANSFER_PHOTOS_PENDING'; end if;
  return to_jsonb(replace(encoded,E'\n',''));
 end if;
 if exists(select 1 from jsonb_array_elements(transfer_lines) with ordinality t(line,position)
  where line ? 'photoUri' and not exists(select 1 from private.branch_transfer_photos p where p.transfer_id=p_id and p.position=t.position))
  then raise exception 'TRANSFER_PHOTOS_PENDING'; end if;
 select coalesce(jsonb_agg(t.position order by t.position),'[]'::jsonb) into positions
  from jsonb_array_elements(transfer_lines) with ordinality t(line,position) where line ? 'photoUri';
 return positions;
end $$;

create function private.clear_branch_transfer_photos() returns trigger
language plpgsql set search_path='' as $$
begin
 delete from private.branch_transfer_photos where transfer_id=new.id;
 return new;
end $$;
create trigger clear_branch_transfer_photos after update of accepted_at,cancelled_at on private.branch_transfer_inbox
 for each row when ((old.accepted_at is null and new.accepted_at is not null) or
 (old.cancelled_at is null and new.cancelled_at is not null)) execute function private.clear_branch_transfer_photos();

-- Article lookup is used only after ID and barcode lookup fail. Refuse ambiguous matches.
do $$
declare
 definition text:=replace(pg_get_functiondef('private.apply_store_command_before_receipt_products(jsonb,jsonb,text,timestamptz,boolean)'::regprocedure),chr(13)||chr(10),chr(10));
 marker text:=$key$   if product is null then$key$||chr(10)||$key$    product:=jsonb_build_object('id',item->>'productId'$key$;
 lookup text:=$key$   if product is null and nullif(btrim(item->>'article'),'') is not null then
    if (select count(*) from jsonb_array_elements(result->'products') p
        where lower(btrim(p->>'article'))=lower(btrim(item->>'article'))
         and (nullif(p->>'code','') is null or nullif(item->>'code','') is null))>1 then
     raise exception 'TRANSFER_PRODUCT_AMBIGUOUS';
    end if;
    select p into product from jsonb_array_elements(result->'products') p
    where lower(btrim(p->>'article'))=lower(btrim(item->>'article'))
     and (nullif(p->>'code','') is null or nullif(item->>'code','') is null);
   end if;
$key$;
begin
 if strpos(definition,marker)=0 then raise exception 'TRANSFER_MATCH_MARKER_NOT_FOUND'; end if;
 execute replace(definition,marker,lookup||marker);
end $$;

alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_transfer_photos;
create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare
 kind text:=c->>'type'; result jsonb; branch uuid;
 receiving_id text:=c->>'transferId'; original jsonb; received jsonb; lines jsonb; products jsonb;
begin
 if kind is null or kind not in ('branchTransferSend','branchTransferAccept') or coalesce(s->'processed' ? op,false) then
  return private.apply_store_command_before_transfer_photos(s,c,op,stamp,is_admin);
 end if;
 if is_admin is not true then raise exception 'ADMIN_REQUIRED'; end if;
 branch:=(private.store_member()).org_id;

 if kind='branchTransferAccept' then
  select body->'lines' into original from private.branch_transfer_inbox t
   where t.id=receiving_id and t.org_id=branch and t.accepted_at is null and t.cancelled_at is null for update;
  if exists(select 1 from jsonb_array_elements(original) with ordinality a(line,position)
   where a.line ? 'photoUri' and (
    not exists(select 1 from private.branch_transfer_photos p where p.transfer_id=receiving_id and p.position=a.position)
    or not exists(select 1 from storage.objects o where o.bucket_id='product-photos'
     and o.name=branch::text||'/branch-transfer/'||receiving_id||'/'||a.position::text||'.jpg')
   )) then raise exception 'TRANSFER_PHOTOS_PENDING'; end if;
 end if;
 result:=private.apply_store_command_before_transfer_photos(s,c,op,stamp,is_admin);
 if kind='branchTransferSend' and c->'includePhotos'='true'::jsonb then
  select jsonb_agg(l.value||case when p.value->>'photoUri' like 'storage://'||branch::text||'/%'
   then jsonb_build_object('photoUri',p.value->>'photoUri') else '{}'::jsonb end order by l.ordinality)
  into lines
  from private.branch_transfer_outbox o
  cross join lateral jsonb_array_elements(o.body->'lines') with ordinality l
  left join lateral jsonb_array_elements(s->'products') p(value) on p.value->>'id'=l.value->>'productId'
  where o.id=op and o.org_id=branch;
  update private.branch_transfer_outbox o set body=jsonb_set(o.body,'{lines}',lines)
   where o.id=op and o.org_id=branch;
  return result;
 end if;
 if kind='branchTransferSend' then return result; end if;
 if not exists(select 1 from jsonb_array_elements(original) l where l ? 'photoUri') then return result; end if;
 select m.value->'lines' into strict received from jsonb_array_elements(result->'movements') m
 where m.value->>'id'=op and m.value->>'stockDocument'='branchTransferAccept';
 with attachments as (
  select distinct on (r.line->>'productId') r.line->>'productId' as id,
   'storage://'||branch::text||'/branch-transfer/'||receiving_id||'/'||a.position::text||'.jpg' as uri
  from jsonb_array_elements(original) with ordinality a(line,position)
  join jsonb_array_elements(received) with ordinality r(line,position) using(position)
  where a.line ? 'photoUri' order by r.line->>'productId',a.position
 )
 select jsonb_agg(p.value||case when a.uri is not null and nullif(p.value->>'photoUri','') is null
  then jsonb_build_object('photoUri',a.uri) else '{}'::jsonb end order by p.ordinality)
 into products from jsonb_array_elements(result->'products') with ordinality p
 left join attachments a on a.id=p.value->>'id';
 return jsonb_set(result,'{products}',products);
end $$;

revoke all on function public.branch_transfer_photo_sign(text,integer,text),public.branch_transfer_photo_deliver(text,text,text),
 public.branch_transfer_photo_data(text,integer),private.clear_branch_transfer_photos(),
 private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
 private.apply_store_command_before_transfer_photos(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
grant execute on function public.branch_transfer_photo_sign(text,integer,text),public.branch_transfer_photo_data(text,integer) to authenticated;
grant execute on function public.branch_transfer_photo_deliver(text,text,text) to anon;
