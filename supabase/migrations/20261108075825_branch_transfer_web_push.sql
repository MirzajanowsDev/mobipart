create extension if not exists pg_net;

create table private.branch_push_subscriptions (
 endpoint text primary key,
 org_id uuid not null references public.organizations(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 subscription jsonb not null
);
create index branch_push_subscriptions_org on private.branch_push_subscriptions(org_id,user_id);
alter table private.branch_push_subscriptions enable row level security;
revoke all on private.branch_push_subscriptions from public,anon,authenticated;

create function public.branch_push_public_key() returns text
language plpgsql security definer set search_path='' as $$
declare member public.memberships;
begin
 member:=private.store_member();
 if member.role not in ('OWNER','MANAGER') or private.branch_transfer_peer(member.org_id) is null then
  raise exception 'ADMIN_REQUIRED';
 end if;
 return (select decrypted_secret from vault.decrypted_secrets where name='mobipart_push_public');
end $$;

create function public.branch_push_subscription(p_subscription jsonb,p_enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
declare member public.memberships; endpoint_url text:=p_subscription->>'endpoint';
begin
 member:=private.store_member();
 if member.role not in ('OWNER','MANAGER') or private.branch_transfer_peer(member.org_id) is null then
  raise exception 'ADMIN_REQUIRED';
 end if;
 if endpoint_url is null or length(endpoint_url)>2048 or endpoint_url !~ '^https://([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)/[^[:space:]]+$' then
  raise exception 'INVALID_PUSH_SUBSCRIPTION';
 end if;
 if not p_enabled then
  delete from private.branch_push_subscriptions s where s.endpoint=endpoint_url and s.org_id=member.org_id and s.user_id=member.user_id;
  return;
 end if;
 if coalesce(p_subscription#>>'{keys,p256dh}','') !~ '^[A-Za-z0-9_-]{87}$'
  or coalesce(p_subscription#>>'{keys,auth}','') !~ '^[A-Za-z0-9_-]{22}$' then
  raise exception 'INVALID_PUSH_SUBSCRIPTION';
 end if;
 insert into private.branch_push_subscriptions(endpoint,org_id,user_id,subscription)
 values(endpoint_url,member.org_id,member.user_id,jsonb_build_object('endpoint',endpoint_url,'keys',p_subscription->'keys'))
 on conflict(endpoint) do update set org_id=excluded.org_id,user_id=excluded.user_id,subscription=excluded.subscription;
end $$;

create function public.branch_push_dispatch(p_token text,p_transfer_id text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare token text; transfer private.branch_transfer_inbox; targets jsonb;
begin
 select decrypted_secret into token from vault.decrypted_secrets where name='mobipart_push_dispatch_token';
 if token is null or p_token is null or length(p_token)<>64
  or extensions.digest(p_token,'sha256') is distinct from extensions.digest(token,'sha256') then
  raise exception 'INVALID_PUSH_TOKEN';
 end if;
 select * into transfer from private.branch_transfer_inbox where id=p_transfer_id and accepted_at is null;
 if not found then return null; end if;
 select coalesce(jsonb_agg(s.subscription),'[]'::jsonb) into targets
 from private.branch_push_subscriptions s
 where s.org_id=transfer.org_id and exists(select 1 from public.memberships m
  where m.org_id=s.org_id and m.user_id=s.user_id and m.role in ('OWNER','MANAGER'));
 return jsonb_build_object('id',transfer.id,'number',transfer.body->>'number',
  'from',case when transfer.body->>'from'='815acd79-6c54-498a-b394-f9aa9bdbc67a' then 'Ош' else 'Кара-Суу' end,
  'targets',targets,
  'publicKey',(select decrypted_secret from vault.decrypted_secrets where name='mobipart_push_public'),
  'privateKey',(select decrypted_secret from vault.decrypted_secrets where name='mobipart_push_private'));
end $$;

create function public.branch_push_prune(p_endpoints text[]) returns void
language sql security definer set search_path='' as $$
 delete from private.branch_push_subscriptions where endpoint=any(p_endpoints)
$$;

revoke all on function public.branch_push_public_key(),public.branch_push_subscription(jsonb,boolean),
 public.branch_push_dispatch(text,text),public.branch_push_prune(text[]) from public,anon,authenticated;
grant execute on function public.branch_push_public_key(),public.branch_push_subscription(jsonb,boolean) to authenticated;
grant execute on function public.branch_push_dispatch(text,text),public.branch_push_prune(text[]) to service_role;

create function private.queue_branch_transfer_push() returns trigger
language plpgsql set search_path='' as $$
declare token text; project text;
begin
 if not exists(select 1 from private.branch_push_subscriptions s where s.org_id=new.org_id) then return new; end if;
 select decrypted_secret into token from vault.decrypted_secrets where name='mobipart_push_dispatch_token';
 if token is null then return new; end if;
 project:=case new.org_id::text when '815acd79-6c54-498a-b394-f9aa9bdbc67a' then 'sgqumdslrfwnenqdgfyh'
  when 'ff283a62-e04d-4832-8388-3a97bb69c009' then 'zgeltaghwswpquyxlpcu' end;
 if project is not null then
  perform net.http_post(url:='https://'||project||'.supabase.co/functions/v1/branch-push',
   body:=jsonb_build_object('transferId',new.id),
   headers:=jsonb_build_object('Content-Type','application/json','X-Mobipart-Push-Token',token),
   timeout_milliseconds:=12000);
 end if;
 return new;
exception when others then
 -- A temporary push queue failure must never reject a stock transfer.
 raise warning 'Could not queue branch transfer push (%).',sqlstate;
 return new;
end $$;
revoke all on function private.queue_branch_transfer_push() from public,anon,authenticated;
create trigger queue_branch_transfer_push after insert on private.branch_transfer_inbox
 for each row execute function private.queue_branch_transfer_push();
