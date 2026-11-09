alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_sale_prices;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare line jsonb; item jsonb; product_id text; price bigint; catalog_price bigint;
 original_prices jsonb:='{}'; overrides jsonb:='{}'; working jsonb; result jsonb;
 selective boolean;
begin
 if c->>'type' is distinct from 'sale' or jsonb_typeof(c->'lines') is distinct from 'array'
  or not exists(select 1 from jsonb_array_elements(case when jsonb_typeof(c->'lines')='array' then c->'lines' else '[]'::jsonb end) l where l ? 'price') then
  return private.apply_store_command_before_sale_prices(s,c,op,stamp,is_admin);
 end if;
 if jsonb_array_length(c->'lines') not between 1 and 500 then raise exception 'INVALID_LINES'; end if;
 if exists(select 1 from jsonb_array_elements(c->'lines') l group by l->>'productId'
  having count(distinct coalesce(l->'price','null'::jsonb))>1) then raise exception 'INVALID_LINES'; end if;
 selective:=exists(select 1 from jsonb_array_elements(c->'lines') l where l ? 'discountPercent');
 for line in select value from jsonb_array_elements(c->'lines') where value ? 'price' loop
  product_id:=line->>'productId';
  select value into item from jsonb_array_elements(s->'products') where value->>'id'=product_id;
  if item is null then raise exception 'PRODUCT_NOT_FOUND'; end if;
  price:=private.crm_number(line->'price');
  catalog_price:=(item->>'price')::bigint;
  if price<catalog_price then raise exception 'SALE_PRICE_TOO_LOW'; end if;
  if price>catalog_price then
   if private.crm_number(coalesce(line->'discountPercent','0'::jsonb),10000)>0
    or private.crm_number(coalesce(c->'discountPercent','0'::jsonb),10000)>0
    or (not selective and private.crm_number(coalesce(c->'discount','0'::jsonb))>0)
   then raise exception 'SALE_PRICE_DISCOUNT'; end if;
   overrides:=overrides||jsonb_build_object(product_id,price);
   original_prices:=original_prices||jsonb_build_object(product_id,catalog_price);
  end if;
 end loop;
 if overrides='{}'::jsonb then return private.apply_store_command_before_sale_prices(s,c,op,stamp,is_admin); end if;
 -- Use the existing sale, discount, debt, and stock calculations with the actual sale prices.
 -- Restore the catalog prices before the organization snapshot is written.
 working:=jsonb_set(s,'{products}',(
  select jsonb_agg(case when overrides ? (p->>'id') then jsonb_set(p,'{price}',overrides->(p->>'id')) else p end order by position)
  from jsonb_array_elements(s->'products') with ordinality x(p,position)
 ));
 result:=private.apply_store_command_before_sale_prices(working,c,op,stamp,is_admin);
 return jsonb_set(result,'{products}',(
  select jsonb_agg(case when original_prices ? (p->>'id') then jsonb_set(p,'{price}',original_prices->(p->>'id')) else p end order by position)
  from jsonb_array_elements(result->'products') with ordinality x(p,position)
 ));
end $$;
revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
 private.apply_store_command_before_sale_prices(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;

do $draft_prices$
declare definition text; updated text;
begin
 definition:=pg_get_functiondef('private.apply_store_command_before_expense_editing(jsonb,jsonb,text,timestamptz,boolean)'::regprocedure);
 updated:=replace(definition,'pair.key not like ''lineDiscount:%''','(pair.key not like ''lineDiscount:%'' and pair.key not like ''linePrice:%'')');
 if updated=definition then raise exception 'UNEXPECTED_DRAFT_FUNCTION'; end if;
 execute updated;
end $draft_prices$;

create or replace function public.branch_transfer_incoming() returns jsonb
language plpgsql security definer set search_path='' as $$
declare member public.memberships;
begin
 member:=private.store_member();
 if private.branch_transfer_peer(member.org_id) is null then raise exception 'INVALID_TRANSFER_DESTINATION'; end if;
 return coalesce((
  select jsonb_agg(jsonb_build_object('id',t.id,'number',t.body->>'number','at',t.body->>'at','from',t.body->>'from','lines',(
   select coalesce(jsonb_agg(jsonb_build_object('productId',l->>'productId','name',l->>'name','qty',l->'qty','unit',l->>'unit') order by position),'[]'::jsonb)
   from jsonb_array_elements(t.body->'lines') with ordinality x(l,position)
  )) order by t.body->>'at') from private.branch_transfer_inbox t where t.org_id=member.org_id and t.accepted_at is null
 ),'[]'::jsonb);
end $$;

create or replace function public.branch_push_public_key() returns text
language plpgsql security definer set search_path='' as $$
declare member public.memberships;
begin
 member:=private.store_member();
 if private.branch_transfer_peer(member.org_id) is null then
  raise exception 'ADMIN_REQUIRED';
 end if;
 return (select decrypted_secret from vault.decrypted_secrets where name='mobipart_push_public');
end $$;

create or replace function public.branch_push_subscription(p_subscription jsonb,p_enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
declare member public.memberships; endpoint_url text:=p_subscription->>'endpoint';
begin
 member:=private.store_member();
 if private.branch_transfer_peer(member.org_id) is null then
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

create or replace function public.branch_push_dispatch(p_token text,p_transfer_id text) returns jsonb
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
  where m.org_id=s.org_id and m.user_id=s.user_id);
 return jsonb_build_object('id',transfer.id,'number',transfer.body->>'number',
  'from',case when transfer.body->>'from'='815acd79-6c54-498a-b394-f9aa9bdbc67a' then 'Ош' else 'Кара-Суу' end,
  'targets',targets,
  'publicKey',(select decrypted_secret from vault.decrypted_secrets where name='mobipart_push_public'),
  'privateKey',(select decrypted_secret from vault.decrypted_secrets where name='mobipart_push_private'));
end $$;

