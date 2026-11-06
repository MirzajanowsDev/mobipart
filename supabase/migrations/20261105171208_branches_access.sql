-- Resolve the requested branch only after verifying the authenticated user's membership.
create or replace function private.store_member() returns public.memberships
language plpgsql volatile set search_path='' as $$
declare m public.memberships; requested text; n integer;
begin
 if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
 requested:=nullif(coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb->>'x-mobipart-branch','');
 select count(*) into n from public.memberships where user_id=auth.uid();
 if n=0 then raise exception 'MEMBERSHIP_REQUIRED'; end if;
 if requested is null then
  if n<>1 then raise exception 'BRANCH_REQUIRED'; end if;
  select * into m from public.memberships where user_id=auth.uid();
 else
  select * into m from public.memberships where user_id=auth.uid() and org_id::text=requested;
 end if;
 if m.id is null then raise exception 'MEMBERSHIP_REQUIRED'; end if;
 return m;
end $$;

create or replace function public.mobipart_branches() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'name',coalesce(s.payload->>'name',o.name),'role',m.role) order by o.created_at,o.id),'[]'::jsonb)
 from public.memberships m join public.organizations o on o.id=m.org_id left join public.store_crm_snapshots s on s.org_id=o.id
 where m.user_id=auth.uid();
$$;
revoke all on function public.mobipart_branches() from public,anon;
grant execute on function public.mobipart_branches() to authenticated;
-- Group branches so rights are never inferred from unrelated organizations.
create table private.mobipart_branch_groups (org_id uuid primary key references public.organizations(id) on delete cascade, group_id uuid not null);
revoke all on private.mobipart_branch_groups from public,anon,authenticated;

do $$
declare original uuid; created uuid; group_key uuid:=gen_random_uuid(); owner_id uuid;
begin
 select o.id,m.user_id into strict original,owner_id from public.organizations o join public.memberships m on m.org_id=o.id and m.role='OWNER';
 update public.organizations set name='Филиал Кара-суу' where id=original;
 update public.store_crm_snapshots set payload=jsonb_set(payload,'{name}',to_jsonb('Филиал Кара-суу'::text)) where org_id=original;
 insert into public.organizations(name) values('Филиал Ош') returning id into created;
 insert into private.mobipart_branch_groups(org_id,group_id) values(original,group_key),(created,group_key);
 insert into public.memberships(user_id,org_id,role) select user_id,created,role from public.memberships where org_id=original and role in ('OWNER','MANAGER');
 insert into public.store_crm_snapshots(org_id,payload,updated_by) values(created,jsonb_build_object('version',1,'name','Филиал Ош','products','[]'::jsonb,'contacts','[]'::jsonb,'debts','[]'::jsonb,'movements','[]'::jsonb,'processed','[]'::jsonb),owner_id);
end $$;
create or replace function public.store_staff(p_action text default 'list',p_user uuid default null,p_role text default 'CASHIER') returns jsonb
language plpgsql security definer set search_path='' as $$
declare m public.memberships; target public.memberships; group_key uuid;
begin
 m:=private.store_member(); perform 1 from public.organizations where id=m.org_id for update; m:=private.store_member();
 if m.role not in ('OWNER','MANAGER') then raise exception 'ADMIN_REQUIRED'; end if;
 select group_id into strict group_key from private.mobipart_branch_groups where org_id=m.org_id;
 if p_action<>'list' then
  if p_user is null or p_user=auth.uid() or p_role not in ('MANAGER','CASHIER') then raise exception 'INVALID_STAFF_CHANGE'; end if;
  select * into target from public.memberships where org_id=m.org_id and user_id=p_user for update;
  if exists(select 1 from public.memberships where user_id=p_user and role='OWNER') then raise exception 'OWNER_PROTECTED'; end if;
  if p_action='add' then
   if exists(select 1 from public.memberships where user_id=p_user) then raise exception 'ALREADY_MEMBER'; end if;
   if p_role='MANAGER' then
    insert into public.memberships(user_id,org_id,role) select p_user,org_id,'MANAGER' from private.mobipart_branch_groups where group_id=group_key;
   else insert into public.memberships(user_id,org_id,role) values(p_user,m.org_id,'CASHIER'); end if;
  elsif p_action='role' then
   if target.id is null then raise exception 'MEMBERSHIP_REQUIRED'; end if;
   if p_role='MANAGER' then
    update public.memberships set role='MANAGER' where user_id=p_user and org_id=m.org_id;
    insert into public.memberships(user_id,org_id,role) select p_user,b.org_id,'MANAGER' from private.mobipart_branch_groups b where b.group_id=group_key and not exists(select 1 from public.memberships x where x.org_id=b.org_id and x.user_id=p_user);
   else
    delete from public.memberships where user_id=p_user and org_id in (select org_id from private.mobipart_branch_groups where group_id=group_key) and org_id<>m.org_id;
    update public.memberships set role='CASHIER' where id=target.id;
   end if;
  elsif p_action='remove' then
   if target.id is null then raise exception 'MEMBERSHIP_REQUIRED'; end if;
   delete from public.memberships where user_id=p_user and org_id in (select org_id from private.mobipart_branch_groups where group_id=group_key);
  else raise exception 'INVALID_COMMAND'; end if;
  insert into private.store_commands(org_id,id,actor_id,command) values(m.org_id,gen_random_uuid()::text,auth.uid(),jsonb_build_object('type','staff','action',p_action,'userId',p_user,'role',p_role));
 end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',x.user_id,'email',u.email,'login',(select login from private.store_logins where user_id=u.id),'role',x.role) order by x.created_at) from public.memberships x join auth.users u on u.id=x.user_id where x.org_id=m.org_id),'[]'::jsonb);
end $$;
