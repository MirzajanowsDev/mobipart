-- Keep inter-branch photos staged independently from the inventory transaction.
do $$
declare
 definition text:=pg_get_functiondef('private.apply_store_command_before_transfer_details(jsonb,jsonb,text,timestamptz,boolean)'::regprocedure);
begin
 -- Later installations may wrap the photo handler several times. Locate its unique guard.
 select pg_get_functiondef(p.oid) into strict definition from pg_proc p
 join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='private' and p.proname like 'apply_store_command_before_%'
 and p.prosrc like '%then raise exception ''TRANSFER_PHOTOS_PENDING''; end if;%'
 and p.prosrc like '%receiving_id%';
 definition:=regexp_replace(definition,
  $pattern$ if exists\(select 1 from jsonb_array_elements\(original\) with ordinality a\(line,position\).*?then raise exception 'TRANSFER_PHOTOS_PENDING'; end if;$pattern$,'','s');
 if position('TRANSFER_PHOTOS_PENDING' in definition)>0 then raise exception 'TRANSFER_PHOTO_GUARD_NOT_REMOVED'; end if;
 definition:=replace(definition,'where a.line ? ''photoUri'' order by',
  'where a.line ? ''photoUri'' and exists(select 1 from storage.objects o where o.bucket_id=''product-photos'' and o.name=branch::text||''/branch-transfer/''||receiving_id||''/''||a.position::text||''.jpg'') order by');
 execute definition;
end $$;

do $$
declare definition text:=pg_get_functiondef('private.clear_branch_transfer_photos()'::regprocedure);
begin
 if position('begin' in definition)=0 then raise exception 'TRANSFER_PHOTO_CLEANUP_MARKER_NOT_FOUND'; end if;
 execute replace(definition,'begin','begin if new.cancelled_at is null then return new; end if;');
end $$;

do $$
declare definition text:=pg_get_functiondef('public.branch_transfer_photo_deliver(text,text,text)'::regprocedure);
 marker text:=' if receiver.accepted_at is not null and not resend then return ''{}''::jsonb; end if;';
begin
 if position(marker in definition)=0 then raise exception 'TRANSFER_LATE_PHOTO_GUARD_NOT_FOUND'; end if;
 execute replace(definition,marker,'');
end $$;

create function public.branch_transfer_pending_photo_imports() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare member public.memberships;
begin
 member:=private.store_member();
 if auth.uid() is null or member.role is null or member.role not in ('OWNER','MANAGER') then
  raise exception 'ADMIN_REQUIRED';
 end if;
 return coalesce((select jsonb_agg(id) from (
  select t.id from private.branch_transfer_inbox t
  where t.org_id=member.org_id and t.accepted_at is not null and t.cancelled_at is null
  and exists(select 1 from private.branch_transfer_photos p where p.transfer_id=t.id)
  order by t.accepted_at,t.id limit 3
 ) pending),'[]'::jsonb);
end $$;
revoke all on function public.branch_transfer_pending_photo_imports() from public,anon,authenticated;
grant execute on function public.branch_transfer_pending_photo_imports() to authenticated;
