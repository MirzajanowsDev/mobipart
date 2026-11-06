-- 202609250001_store_crm_cloud.sql
-- Base tables required by the CRM migrations.
create table public.organizations (id uuid primary key default gen_random_uuid(), name text not null, currency text not null default 'KGS', timezone text not null default 'Asia/Bishkek', created_at timestamptz not null default now());
create table public.memberships (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), org_id uuid not null references public.organizations(id), role text not null check (role in ('OWNER','MANAGER','CASHIER','WAREHOUSEMAN','OBSERVER')), created_at timestamptz not null default now());
alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
revoke all on public.organizations, public.memberships from anon, authenticated;
grant select on public.organizations, public.memberships to authenticated;
create policy memberships_read_self on public.memberships for select to authenticated using (user_id = (select auth.uid()));
create policy organizations_read_member on public.organizations for select to authenticated using (exists (select 1 from public.memberships m where m.user_id = (select auth.uid()) and m.org_id = organizations.id));

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists public.store_crm_snapshots (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  payload jsonb not null,
  updated_at timestamptz not null default clock_timestamp(),
  updated_by uuid not null references auth.users(id)
);

alter table public.store_crm_snapshots enable row level security;
revoke all on public.store_crm_snapshots from anon, authenticated;

create or replace function private.redact_store_crm_payload(source jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  result jsonb := source;
  item jsonb;
  line jsonb;
  items jsonb := '[]'::jsonb;
  lines jsonb;
begin
  for item in select value from jsonb_array_elements(coalesce(source->'products', '[]'::jsonb)) loop
    items := items || jsonb_build_array(jsonb_set(item, '{cost}', '0'::jsonb, true));
  end loop;
  result := jsonb_set(result, '{products}', items, true);

  items := '[]'::jsonb;
  for item in select value from jsonb_array_elements(coalesce(source->'movements', '[]'::jsonb)) loop
    item := jsonb_set(item, '{cogs}', '0'::jsonb, true);
    if jsonb_typeof(item->'lines') = 'array' then
      lines := '[]'::jsonb;
      for line in select value from jsonb_array_elements(item->'lines') loop
        lines := lines || jsonb_build_array(jsonb_set(line, '{cost}', '0'::jsonb, true));
      end loop;
      item := jsonb_set(item, '{lines}', lines, true);
    end if;
    items := items || jsonb_build_array(item);
  end loop;
  return jsonb_set(result, '{movements}', items, true);
end;
$$;

create or replace function private.merge_store_crm_sensitive(existing jsonb, incoming jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  result jsonb := incoming;
  item jsonb;
  old_item jsonb;
  line jsonb;
  old_line jsonb;
  product jsonb;
  items jsonb := '[]'::jsonb;
  lines jsonb;
  unit_cost bigint;
  movement_cogs bigint;
begin
  for item in select value from jsonb_array_elements(coalesce(incoming->'products', '[]'::jsonb)) loop
    select value into old_item
    from jsonb_array_elements(coalesce(existing->'products', '[]'::jsonb))
    where value->>'id' = item->>'id'
    limit 1;
    item := jsonb_set(item, '{cost}', coalesce(old_item->'cost', '0'::jsonb), true);
    items := items || jsonb_build_array(item);
  end loop;
  result := jsonb_set(result, '{products}', items, true);

  items := '[]'::jsonb;
  for item in select value from jsonb_array_elements(coalesce(incoming->'movements', '[]'::jsonb)) loop
    select value into old_item
    from jsonb_array_elements(coalesce(existing->'movements', '[]'::jsonb))
    where value->>'id' = item->>'id'
    limit 1;

    if old_item is not null then
      item := jsonb_set(item, '{cogs}', coalesce(old_item->'cogs', '0'::jsonb), true);
      if jsonb_typeof(item->'lines') = 'array' then
        lines := '[]'::jsonb;
        for line in select value from jsonb_array_elements(item->'lines') loop
          select value into old_line
          from jsonb_array_elements(coalesce(old_item->'lines', '[]'::jsonb))
          where value->>'productId' = line->>'productId'
          limit 1;
          line := jsonb_set(line, '{cost}', coalesce(old_line->'cost', '0'::jsonb), true);
          lines := lines || jsonb_build_array(line);
        end loop;
        item := jsonb_set(item, '{lines}', lines, true);
      end if;
    elsif item->>'kind' = 'sale' then
      movement_cogs := 0;
      lines := '[]'::jsonb;
      for line in select value from jsonb_array_elements(coalesce(item->'lines', '[]'::jsonb)) loop
        select value into product
        from jsonb_array_elements(coalesce(result->'products', '[]'::jsonb))
        where value->>'id' = line->>'productId'
        limit 1;
        unit_cost := coalesce((product->>'cost')::bigint, 0);
        movement_cogs := movement_cogs + coalesce((line->>'qty')::bigint, 0) * unit_cost;
        lines := lines || jsonb_build_array(jsonb_set(line, '{cost}', to_jsonb(unit_cost), true));
      end loop;
      item := jsonb_set(jsonb_set(item, '{cogs}', to_jsonb(movement_cogs), true), '{lines}', lines, true);
    elsif item->>'kind' = 'purchase' then
      raise exception 'ADMIN_REQUIRED';
    else
      item := jsonb_set(item, '{cogs}', '0'::jsonb, true);
    end if;
    items := items || jsonb_build_array(item);
    old_item := null;
  end loop;
  return jsonb_set(result, '{movements}', items, true);
end;
$$;

create or replace function public.get_store_crm_context()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.memberships%rowtype;
  snapshot public.store_crm_snapshots%rowtype;
  state jsonb;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into member from public.memberships where user_id = auth.uid() order by created_at limit 1;
  if member.id is null then raise exception 'MEMBERSHIP_REQUIRED'; end if;
  select * into snapshot from public.store_crm_snapshots where org_id = member.org_id;
  state := snapshot.payload;
  if state is not null and member.role not in ('OWNER', 'MANAGER') then
    state := private.redact_store_crm_payload(state);
  end if;
  return jsonb_build_object(
    'orgId', member.org_id,
    'role', case when member.role in ('OWNER', 'MANAGER') then 'admin' else 'user' end,
    'payload', state,
    'updatedAt', snapshot.updated_at
  );
end;
$$;

create or replace function public.save_store_crm_state(p_payload jsonb, p_expected_updated_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.memberships%rowtype;
  snapshot public.store_crm_snapshots%rowtype;
  next_payload jsonb;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into member from public.memberships where user_id = auth.uid() order by created_at limit 1;
  if member.id is null then raise exception 'MEMBERSHIP_REQUIRED'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or p_payload->>'version' <> '1' then
    raise exception 'INVALID_PAYLOAD';
  end if;

  select * into snapshot from public.store_crm_snapshots where org_id = member.org_id for update;
  if snapshot.org_id is not null and p_expected_updated_at is distinct from snapshot.updated_at then
    raise exception 'STALE_STATE';
  end if;

  if member.role in ('OWNER', 'MANAGER') or snapshot.org_id is null then
    next_payload := p_payload;
  else
    next_payload := private.merge_store_crm_sensitive(snapshot.payload, p_payload);
  end if;

  insert into public.store_crm_snapshots(org_id, payload, updated_at, updated_by)
  values(member.org_id, next_payload, clock_timestamp(), auth.uid())
  on conflict (org_id) do update set
    payload = excluded.payload,
    updated_at = excluded.updated_at,
    updated_by = excluded.updated_by;

  return public.get_store_crm_context();
end;
$$;

revoke all on function public.get_store_crm_context() from public, anon;
revoke all on function public.save_store_crm_state(jsonb, timestamptz) from public, anon;
grant execute on function public.get_store_crm_context() to authenticated;
grant execute on function public.save_store_crm_state(jsonb, timestamptz) to authenticated;


-- 202609250002_product_photos.sql
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values('product-photos', 'product-photos', true, 10485760, array['image/jpeg'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "Store members select product photos"
on storage.objects for select to authenticated
using (
  bucket_id = 'product-photos'
  and exists (
    select 1 from public.memberships m
    where m.user_id = (select auth.uid())
      and m.org_id::text = (storage.foldername(name))[1]
  )
);

create policy "Store members upload product photos"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'product-photos'
  and exists (
    select 1 from public.memberships m
    where m.user_id = (select auth.uid())
      and m.org_id::text = (storage.foldername(name))[1]
  )
);

create policy "Store members update product photos"
on storage.objects for update to authenticated
using (
  bucket_id = 'product-photos'
  and exists (
    select 1 from public.memberships m
    where m.user_id = (select auth.uid())
      and m.org_id::text = (storage.foldername(name))[1]
  )
)
with check (
  bucket_id = 'product-photos'
  and exists (
    select 1 from public.memberships m
    where m.user_id = (select auth.uid())
      and m.org_id::text = (storage.foldername(name))[1]
  )
);

create policy "Store members delete product photos"
on storage.objects for delete to authenticated
using (
  bucket_id = 'product-photos'
  and exists (
    select 1 from public.memberships m
    where m.user_id = (select auth.uid())
      and m.org_id::text = (storage.foldername(name))[1]
  )
);


-- 20260926092930_admin_product_edit.sql
create or replace function private.merge_store_crm_sensitive(existing jsonb, incoming jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  result jsonb := incoming;
  item jsonb;
  old_item jsonb;
  line jsonb;
  old_line jsonb;
  product jsonb;
  items jsonb := '[]'::jsonb;
  lines jsonb;
  unit_cost bigint;
  movement_cogs bigint;
  sold_qty bigint;
  next_stock bigint;
begin
  if jsonb_typeof(existing->'products') <> 'array' or jsonb_typeof(incoming->'products') <> 'array' then
    raise exception 'INVALID_PRODUCTS';
  end if;

  -- A regular user cannot delete or edit an existing product. Stock is derived
  -- only from newly recorded sales; admins bypass this function entirely.
  for item in select value from jsonb_array_elements(existing->'products') loop
    if not exists (
      select 1 from jsonb_array_elements(incoming->'products') candidate(value)
      where candidate.value->>'id' = item->>'id'
    ) then
      raise exception 'ADMIN_REQUIRED';
    end if;

    select coalesce(sum((sale_line.value->>'qty')::bigint), 0) into sold_qty
    from jsonb_array_elements(coalesce(incoming->'movements', '[]'::jsonb)) sale(value)
    cross join lateral jsonb_array_elements(coalesce(sale.value->'lines', '[]'::jsonb)) sale_line(value)
    where sale.value->>'kind' = 'sale'
      and sale_line.value->>'productId' = item->>'id'
      and not exists (
        select 1 from jsonb_array_elements(coalesce(existing->'movements', '[]'::jsonb)) old_sale(value)
        where old_sale.value->>'id' = sale.value->>'id'
      );

    next_stock := coalesce((item->>'stock')::bigint, 0) - sold_qty;
    if next_stock < 0 then raise exception 'INSUFFICIENT_STOCK'; end if;
    item := jsonb_set(item, '{stock}', to_jsonb(next_stock), true);
    items := items || jsonb_build_array(item);
  end loop;

  -- Creating a new product remains available to a regular user, but it starts
  -- without a hidden purchase cost. Later edits require an administrator.
  for item in select value from jsonb_array_elements(incoming->'products') loop
    if not exists (
      select 1 from jsonb_array_elements(existing->'products') old_product(value)
      where old_product.value->>'id' = item->>'id'
    ) then
      item := jsonb_set(item, '{cost}', '0'::jsonb, true);
      items := items || jsonb_build_array(item);
    end if;
  end loop;
  result := jsonb_set(result, '{products}', items, true);

  items := '[]'::jsonb;
  for item in select value from jsonb_array_elements(coalesce(incoming->'movements', '[]'::jsonb)) loop
    select value into old_item
    from jsonb_array_elements(coalesce(existing->'movements', '[]'::jsonb))
    where value->>'id' = item->>'id'
    limit 1;

    if old_item is not null then
      item := jsonb_set(item, '{cogs}', coalesce(old_item->'cogs', '0'::jsonb), true);
      if jsonb_typeof(item->'lines') = 'array' then
        lines := '[]'::jsonb;
        for line in select value from jsonb_array_elements(item->'lines') loop
          select value into old_line
          from jsonb_array_elements(coalesce(old_item->'lines', '[]'::jsonb))
          where value->>'productId' = line->>'productId'
          limit 1;
          line := jsonb_set(line, '{cost}', coalesce(old_line->'cost', '0'::jsonb), true);
          lines := lines || jsonb_build_array(line);
        end loop;
        item := jsonb_set(item, '{lines}', lines, true);
      end if;
    elsif item->>'kind' = 'sale' then
      movement_cogs := 0;
      lines := '[]'::jsonb;
      for line in select value from jsonb_array_elements(coalesce(item->'lines', '[]'::jsonb)) loop
        select value into product
        from jsonb_array_elements(coalesce(result->'products', '[]'::jsonb))
        where value->>'id' = line->>'productId'
        limit 1;
        unit_cost := coalesce((product->>'cost')::bigint, 0);
        movement_cogs := movement_cogs + coalesce((line->>'qty')::bigint, 0) * unit_cost;
        lines := lines || jsonb_build_array(jsonb_set(line, '{cost}', to_jsonb(unit_cost), true));
      end loop;
      item := jsonb_set(jsonb_set(item, '{cogs}', to_jsonb(movement_cogs), true), '{lines}', lines, true);
    elsif item->>'kind' = 'purchase' then
      raise exception 'ADMIN_REQUIRED';
    else
      item := jsonb_set(item, '{cogs}', '0'::jsonb, true);
    end if;
    items := items || jsonb_build_array(item);
    old_item := null;
  end loop;
  return jsonb_set(result, '{movements}', items, true);
end;
$$;


-- 20260927110952_validate_discounted_sales.sql
create or replace function private.merge_store_crm_sensitive(existing jsonb, incoming jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  result jsonb := incoming;
  item jsonb;
  old_item jsonb;
  line jsonb;
  old_line jsonb;
  product jsonb;
  items jsonb := '[]'::jsonb;
  lines jsonb;
  unit_cost bigint;
  product_price bigint;
  movement_cogs bigint;
  sale_gross bigint;
  sale_discount bigint;
  sale_discount_percent bigint;
  sale_total bigint;
  sold_qty bigint;
  next_stock bigint;
begin
  if jsonb_typeof(existing->'products') <> 'array' or jsonb_typeof(incoming->'products') <> 'array' then
    raise exception 'INVALID_PRODUCTS';
  end if;

  -- Users cannot edit existing catalog rows; inventory reduction is derived
  -- from new sale lines. Admins are authorized by save_store_crm_state.
  for item in select value from jsonb_array_elements(existing->'products') loop
    if not exists (
      select 1 from jsonb_array_elements(incoming->'products') candidate(value)
      where candidate.value->>'id' = item->>'id'
    ) then raise exception 'ADMIN_REQUIRED'; end if;

    select coalesce(sum((sale_line.value->>'qty')::bigint), 0) into sold_qty
    from jsonb_array_elements(coalesce(incoming->'movements', '[]'::jsonb)) sale(value)
    cross join lateral jsonb_array_elements(coalesce(sale.value->'lines', '[]'::jsonb)) sale_line(value)
    where sale.value->>'kind' = 'sale'
      and sale_line.value->>'productId' = item->>'id'
      and not exists (
        select 1 from jsonb_array_elements(coalesce(existing->'movements', '[]'::jsonb)) old_sale(value)
        where old_sale.value->>'id' = sale.value->>'id'
      );
    next_stock := coalesce((item->>'stock')::bigint, 0) - sold_qty;
    if next_stock < 0 then raise exception 'INSUFFICIENT_STOCK'; end if;
    item := jsonb_set(item, '{stock}', to_jsonb(next_stock), true);
    items := items || jsonb_build_array(item);
  end loop;

  -- A new product may be created by either role, but users cannot set its cost.
  for item in select value from jsonb_array_elements(incoming->'products') loop
    if not exists (
      select 1 from jsonb_array_elements(existing->'products') old_product(value)
      where old_product.value->>'id' = item->>'id'
    ) then
      item := jsonb_set(item, '{cost}', '0'::jsonb, true);
      items := items || jsonb_build_array(item);
    end if;
  end loop;
  result := jsonb_set(result, '{products}', items, true);

  items := '[]'::jsonb;
  for item in select value from jsonb_array_elements(coalesce(incoming->'movements', '[]'::jsonb)) loop
    select value into old_item
    from jsonb_array_elements(coalesce(existing->'movements', '[]'::jsonb))
    where value->>'id' = item->>'id' limit 1;

    if old_item is not null then
      item := jsonb_set(item, '{cogs}', coalesce(old_item->'cogs', '0'::jsonb), true);
      if jsonb_typeof(item->'lines') = 'array' then
        lines := '[]'::jsonb;
        for line in select value from jsonb_array_elements(item->'lines') loop
          select value into old_line
          from jsonb_array_elements(coalesce(old_item->'lines', '[]'::jsonb))
          where value->>'productId' = line->>'productId' limit 1;
          line := jsonb_set(line, '{cost}', coalesce(old_line->'cost', '0'::jsonb), true);
          lines := lines || jsonb_build_array(line);
        end loop;
        item := jsonb_set(item, '{lines}', lines, true);
      end if;
    elsif item->>'kind' = 'sale' then
      movement_cogs := 0;
      sale_gross := 0;
      lines := '[]'::jsonb;
      for line in select value from jsonb_array_elements(coalesce(item->'lines', '[]'::jsonb)) loop
        select value into product
        from jsonb_array_elements(coalesce(result->'products', '[]'::jsonb))
        where value->>'id' = line->>'productId' limit 1;
        if product is null then raise exception 'PRODUCT_NOT_FOUND'; end if;
        if coalesce((line->>'qty')::bigint, 0) <= 0 then raise exception 'INVALID_QUANTITY'; end if;
        unit_cost := coalesce((product->>'cost')::bigint, 0);
        product_price := coalesce((product->>'price')::bigint, 0);
        movement_cogs := movement_cogs + coalesce((line->>'qty')::bigint, 0) * unit_cost;
        sale_gross := sale_gross + coalesce((line->>'qty')::bigint, 0) * product_price;
        line := jsonb_set(line, '{name}', coalesce(product->'name', '""'::jsonb), true);
        line := jsonb_set(line, '{price}', to_jsonb(product_price), true);
        line := jsonb_set(line, '{cost}', to_jsonb(unit_cost), true);
        line := jsonb_set(line, '{unit}', coalesce(product->'unit', '"шт."'::jsonb), true);
        lines := lines || jsonb_build_array(line);
      end loop;
      sale_discount := coalesce((item->>'discount')::bigint, 0);
      if sale_discount < 0 or sale_discount >= sale_gross then raise exception 'INVALID_DISCOUNT'; end if;
      if item ? 'discountPercent' then
        sale_discount_percent := coalesce((item->>'discountPercent')::bigint, -1);
        if sale_discount_percent < 0 or sale_discount_percent > 10000
          or round(sale_gross::numeric * sale_discount_percent / 10000)::bigint <> sale_discount then
          raise exception 'INVALID_DISCOUNT_PERCENT';
        end if;
      end if;
      sale_total := sale_gross - sale_discount;
      if coalesce((item->>'cash')::bigint, 0) < 0 or coalesce((item->>'cash')::bigint, 0) > sale_total then raise exception 'INVALID_PAYMENT'; end if;
      item := jsonb_set(item, '{discount}', to_jsonb(sale_discount), true);
      item := jsonb_set(item, '{revenue}', to_jsonb(sale_total), true);
      item := jsonb_set(jsonb_set(item, '{cogs}', to_jsonb(movement_cogs), true), '{lines}', lines, true);
    elsif item->>'kind' = 'purchase' then
      raise exception 'ADMIN_REQUIRED';
    else
      item := jsonb_set(item, '{cogs}', '0'::jsonb, true);
    end if;
    items := items || jsonb_build_array(item);
    old_item := null;
    product := null;
  end loop;
  return jsonb_set(result, '{movements}', items, true);
end;
$$;


-- 20260927123609_store_crm_activity_audit.sql
create table if not exists private.store_crm_activity (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  at timestamptz not null,
  actor_id uuid references auth.users(id) on delete set null,
  actor_label text not null,
  entity_type text not null check (entity_type in ('product', 'debt')),
  entity_id text not null,
  entity_name text not null,
  action text not null,
  changes jsonb not null default '{}'::jsonb
);
create index if not exists store_crm_activity_org_id_id_idx
  on private.store_crm_activity (org_id, id desc);
alter table private.store_crm_activity enable row level security;
revoke all on private.store_crm_activity from public, anon, authenticated;

create or replace function private.audit_store_crm_snapshot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_payload jsonb := coalesce(old.payload, '{}'::jsonb);
  new_payload jsonb := coalesce(new.payload, '{}'::jsonb);
  item jsonb;
  old_item jsonb;
  contact jsonb;
  changes jsonb;
  field_name text;
  actor text;
  entity_name text;
begin
  if tg_op = 'INSERT' then old_payload := '{}'::jsonb; end if;
  select coalesce(u.email, new.updated_by::text) into actor
  from auth.users u where u.id = new.updated_by;
  actor := coalesce(actor, new.updated_by::text, 'Пользователь');

  -- Product changes are generated from the committed snapshot, never from a
  -- client-supplied audit object. Purchase costs are intentionally not logged.
  for item in select value from jsonb_array_elements(coalesce(new_payload->'products', '[]'::jsonb)) loop
    select value into old_item
    from jsonb_array_elements(coalesce(old_payload->'products', '[]'::jsonb))
    where value->>'id' = item->>'id' limit 1;
    changes := '{}'::jsonb;
    if old_item is null then
      foreach field_name in array array['name','code','category','price','stock','minimum','unit','archived'] loop
        changes := changes || jsonb_build_object(
          case field_name when 'name' then 'Название' when 'code' then 'Код / QR'
            when 'category' then 'Категория' when 'price' then 'Цена продажи'
            when 'stock' then 'Остаток' when 'minimum' then 'Минимальный остаток'
            when 'unit' then 'Единица' else 'Статус' end,
          jsonb_build_object('after', item->field_name));
      end loop;
      if item ? 'photoUri' then changes := changes || jsonb_build_object('Фото',jsonb_build_object('after','добавлено')); end if;
      insert into private.store_crm_activity(org_id,at,actor_id,actor_label,entity_type,entity_id,entity_name,action,changes)
      values(new.org_id,new.updated_at,new.updated_by,actor,'product',item->>'id',coalesce(item->>'name','Товар'),'Создан товар',changes);
    else
      foreach field_name in array array['name','code','category','price','stock','minimum','unit','archived','photoUri'] loop
        if old_item->field_name is distinct from item->field_name then
          changes := changes || jsonb_build_object(
            case field_name when 'name' then 'Название' when 'code' then 'Код / QR'
              when 'category' then 'Категория' when 'price' then 'Цена продажи'
              when 'stock' then 'Остаток' when 'minimum' then 'Минимальный остаток'
              when 'unit' then 'Единица' when 'archived' then 'Статус' else 'Фото' end,
            jsonb_build_object('before',old_item->field_name,'after',item->field_name));
        end if;
      end loop;
      if changes <> '{}'::jsonb then
        entity_name := coalesce(item->>'name', old_item->>'name', 'Товар');
        insert into private.store_crm_activity(org_id,at,actor_id,actor_label,entity_type,entity_id,entity_name,action,changes)
        values(new.org_id,new.updated_at,new.updated_by,actor,'product',item->>'id',entity_name,
          case when coalesce((item->>'archived')::boolean,false) and not coalesce((old_item->>'archived')::boolean,false)
            then 'Убран из каталога' when not coalesce((item->>'archived')::boolean,false) and coalesce((old_item->>'archived')::boolean,false)
            then 'Возвращён в каталог' else 'Изменён товар' end,changes);
      end if;
    end if;
    old_item := null;
  end loop;

  -- Record debt creation, repayment, due-date and reminder changes.
  for item in select value from jsonb_array_elements(coalesce(new_payload->'debts', '[]'::jsonb)) loop
    select value into old_item
    from jsonb_array_elements(coalesce(old_payload->'debts', '[]'::jsonb))
    where value->>'id' = item->>'id' limit 1;
    select value into contact from jsonb_array_elements(coalesce(new_payload->'contacts', '[]'::jsonb))
      where value->>'id' = item->>'contactId' limit 1;
    entity_name := coalesce(item->>'customerName',contact->>'name',item->>'source','Долг');
    changes := '{}'::jsonb;
    if old_item is null then
      foreach field_name in array array['side','total','paid','due','paused'] loop
        changes := changes || jsonb_build_object(
          case field_name when 'side' then 'Вид долга' when 'total' then 'Сумма'
            when 'paid' then 'Оплачено' when 'due' then 'Срок оплаты' else 'Напоминание' end,
          jsonb_build_object('after',item->field_name));
      end loop;
      insert into private.store_crm_activity(org_id,at,actor_id,actor_label,entity_type,entity_id,entity_name,action,changes)
      values(new.org_id,new.updated_at,new.updated_by,actor,'debt',item->>'id',entity_name,'Создан долг',changes);
    else
      foreach field_name in array array['side','total','paid','due','paused'] loop
        if old_item->field_name is distinct from item->field_name then
          changes := changes || jsonb_build_object(
            case field_name when 'side' then 'Вид долга' when 'total' then 'Сумма'
              when 'paid' then 'Оплачено' when 'due' then 'Срок оплаты' else 'Напоминание' end,
            jsonb_build_object('before',old_item->field_name,'after',item->field_name));
        end if;
      end loop;
      if changes <> '{}'::jsonb then
        insert into private.store_crm_activity(org_id,at,actor_id,actor_label,entity_type,entity_id,entity_name,action,changes)
        values(new.org_id,new.updated_at,new.updated_by,actor,'debt',item->>'id',entity_name,'Изменён долг',changes);
      end if;
    end if;
    old_item := null;
    contact := null;
  end loop;
  return new;
end;
$$;
revoke all on function private.audit_store_crm_snapshot() from public, anon, authenticated;
drop trigger if exists store_crm_snapshot_audit on public.store_crm_snapshots;
create trigger store_crm_snapshot_audit
after insert or update of payload on public.store_crm_snapshots
for each row execute function private.audit_store_crm_snapshot();

create or replace function public.get_store_crm_context()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.memberships%rowtype;
  snapshot public.store_crm_snapshots%rowtype;
  state jsonb;
  activity jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into member from public.memberships where user_id = auth.uid() order by created_at limit 1;
  if member.id is null then raise exception 'MEMBERSHIP_REQUIRED'; end if;
  select * into snapshot from public.store_crm_snapshots where org_id = member.org_id;
  state := snapshot.payload;
  if state is not null and member.role not in ('OWNER', 'MANAGER') then
    state := private.redact_store_crm_payload(state);
  end if;
  select coalesce(jsonb_agg(row_to_json(rows)::jsonb order by rows.id desc),'[]'::jsonb) into activity
  from (
    select id, at, actor_id as "actorId", actor_label as "actorLabel", entity_type as "entityType",
      entity_id as "entityId", entity_name as "entityName", action, changes
    from private.store_crm_activity where org_id=member.org_id order by id desc limit 250
  ) rows;
  if state is not null then state := jsonb_set(state,'{activity}',activity,true); end if;
  return jsonb_build_object(
    'orgId', member.org_id,
    'role', case when member.role in ('OWNER', 'MANAGER') then 'admin' else 'user' end,
    'payload', state,
    'activity', activity,
    'updatedAt', snapshot.updated_at
  );
end;
$$;

create or replace function public.save_store_crm_state(p_payload jsonb, p_expected_updated_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.memberships%rowtype;
  snapshot public.store_crm_snapshots%rowtype;
  next_payload jsonb;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into member from public.memberships where user_id = auth.uid() order by created_at limit 1;
  if member.id is null then raise exception 'MEMBERSHIP_REQUIRED'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or p_payload->>'version' <> '1' then
    raise exception 'INVALID_PAYLOAD';
  end if;
  select * into snapshot from public.store_crm_snapshots where org_id = member.org_id for update;
  if snapshot.org_id is not null and p_expected_updated_at is distinct from snapshot.updated_at then
    raise exception 'STALE_STATE';
  end if;
  if member.role in ('OWNER', 'MANAGER') or snapshot.org_id is null then
    next_payload := p_payload - 'activity';
  else
    next_payload := private.merge_store_crm_sensitive(snapshot.payload, p_payload - 'activity');
  end if;
  insert into public.store_crm_snapshots(org_id, payload, updated_at, updated_by)
  values(member.org_id, next_payload, clock_timestamp(), auth.uid())
  on conflict (org_id) do update set
    payload = excluded.payload,
    updated_at = excluded.updated_at,
    updated_by = excluded.updated_by;
  return public.get_store_crm_context();
end;
$$;
revoke all on function public.get_store_crm_context() from public, anon;
revoke all on function public.save_store_crm_state(jsonb, timestamptz) from public, anon;
grant execute on function public.get_store_crm_context() to authenticated;
grant execute on function public.save_store_crm_state(jsonb, timestamptz) to authenticated;


-- 20260927140000_validate_discount_percentage.sql
create or replace function private.merge_store_crm_sensitive(existing jsonb, incoming jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  result jsonb := incoming;
  item jsonb;
  old_item jsonb;
  line jsonb;
  old_line jsonb;
  product jsonb;
  items jsonb := '[]'::jsonb;
  lines jsonb;
  unit_cost bigint;
  product_price bigint;
  movement_cogs bigint;
  sale_gross bigint;
  sale_discount bigint;
  sale_discount_percent bigint;
  sale_total bigint;
  sold_qty bigint;
  next_stock bigint;
begin
  if jsonb_typeof(existing->'products') <> 'array' or jsonb_typeof(incoming->'products') <> 'array' then
    raise exception 'INVALID_PRODUCTS';
  end if;

  -- Users cannot edit existing catalog rows; inventory reduction is derived
  -- from new sale lines. Admins are authorized by save_store_crm_state.
  for item in select value from jsonb_array_elements(existing->'products') loop
    if not exists (
      select 1 from jsonb_array_elements(incoming->'products') candidate(value)
      where candidate.value->>'id' = item->>'id'
    ) then raise exception 'ADMIN_REQUIRED'; end if;

    select coalesce(sum((sale_line.value->>'qty')::bigint), 0) into sold_qty
    from jsonb_array_elements(coalesce(incoming->'movements', '[]'::jsonb)) sale(value)
    cross join lateral jsonb_array_elements(coalesce(sale.value->'lines', '[]'::jsonb)) sale_line(value)
    where sale.value->>'kind' = 'sale'
      and sale_line.value->>'productId' = item->>'id'
      and not exists (
        select 1 from jsonb_array_elements(coalesce(existing->'movements', '[]'::jsonb)) old_sale(value)
        where old_sale.value->>'id' = sale.value->>'id'
      );
    next_stock := coalesce((item->>'stock')::bigint, 0) - sold_qty;
    if next_stock < 0 then raise exception 'INSUFFICIENT_STOCK'; end if;
    item := jsonb_set(item, '{stock}', to_jsonb(next_stock), true);
    items := items || jsonb_build_array(item);
  end loop;

  -- A new product may be created by either role, but users cannot set its cost.
  for item in select value from jsonb_array_elements(incoming->'products') loop
    if not exists (
      select 1 from jsonb_array_elements(existing->'products') old_product(value)
      where old_product.value->>'id' = item->>'id'
    ) then
      item := jsonb_set(item, '{cost}', '0'::jsonb, true);
      items := items || jsonb_build_array(item);
    end if;
  end loop;
  result := jsonb_set(result, '{products}', items, true);

  items := '[]'::jsonb;
  for item in select value from jsonb_array_elements(coalesce(incoming->'movements', '[]'::jsonb)) loop
    select value into old_item
    from jsonb_array_elements(coalesce(existing->'movements', '[]'::jsonb))
    where value->>'id' = item->>'id' limit 1;

    if old_item is not null then
      item := jsonb_set(item, '{cogs}', coalesce(old_item->'cogs', '0'::jsonb), true);
      if jsonb_typeof(item->'lines') = 'array' then
        lines := '[]'::jsonb;
        for line in select value from jsonb_array_elements(item->'lines') loop
          select value into old_line
          from jsonb_array_elements(coalesce(old_item->'lines', '[]'::jsonb))
          where value->>'productId' = line->>'productId' limit 1;
          line := jsonb_set(line, '{cost}', coalesce(old_line->'cost', '0'::jsonb), true);
          lines := lines || jsonb_build_array(line);
        end loop;
        item := jsonb_set(item, '{lines}', lines, true);
      end if;
    elsif item->>'kind' = 'sale' then
      movement_cogs := 0;
      sale_gross := 0;
      lines := '[]'::jsonb;
      for line in select value from jsonb_array_elements(coalesce(item->'lines', '[]'::jsonb)) loop
        select value into product
        from jsonb_array_elements(coalesce(result->'products', '[]'::jsonb))
        where value->>'id' = line->>'productId' limit 1;
        if product is null then raise exception 'PRODUCT_NOT_FOUND'; end if;
        if coalesce((line->>'qty')::bigint, 0) <= 0 then raise exception 'INVALID_QUANTITY'; end if;
        unit_cost := coalesce((product->>'cost')::bigint, 0);
        product_price := coalesce((product->>'price')::bigint, 0);
        movement_cogs := movement_cogs + coalesce((line->>'qty')::bigint, 0) * unit_cost;
        sale_gross := sale_gross + coalesce((line->>'qty')::bigint, 0) * product_price;
        line := jsonb_set(line, '{name}', coalesce(product->'name', '""'::jsonb), true);
        line := jsonb_set(line, '{price}', to_jsonb(product_price), true);
        line := jsonb_set(line, '{cost}', to_jsonb(unit_cost), true);
        line := jsonb_set(line, '{unit}', coalesce(product->'unit', '"шт."'::jsonb), true);
        lines := lines || jsonb_build_array(line);
      end loop;
      sale_discount := coalesce((item->>'discount')::bigint, 0);
      if sale_discount < 0 or sale_discount >= sale_gross then raise exception 'INVALID_DISCOUNT'; end if;
      if item ? 'discountPercent' then
        sale_discount_percent := coalesce((item->>'discountPercent')::bigint, -1);
        if sale_discount_percent < 0 or sale_discount_percent > 10000
          or round(sale_gross::numeric * sale_discount_percent / 10000)::bigint <> sale_discount then
          raise exception 'INVALID_DISCOUNT_PERCENT';
        end if;
      end if;
      sale_total := sale_gross - sale_discount;
      if coalesce((item->>'cash')::bigint, 0) < 0 or coalesce((item->>'cash')::bigint, 0) > sale_total then raise exception 'INVALID_PAYMENT'; end if;
      item := jsonb_set(item, '{discount}', to_jsonb(sale_discount), true);
      item := jsonb_set(item, '{revenue}', to_jsonb(sale_total), true);
      item := jsonb_set(jsonb_set(item, '{cogs}', to_jsonb(movement_cogs), true), '{lines}', lines, true);
    elsif item->>'kind' = 'purchase' then
      raise exception 'ADMIN_REQUIRED';
    else
      item := jsonb_set(item, '{cogs}', '0'::jsonb, true);
    end if;
    items := items || jsonb_build_array(item);
    old_item := null;
    product := null;
  end loop;
  return jsonb_set(result, '{movements}', items, true);
end;
$$;


-- 20260927202154_launch_hardening.sql
create or replace function private.merge_store_crm_sensitive(existing jsonb, incoming jsonb)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  result jsonb := incoming; item jsonb; old_item jsonb; line jsonb; product jsonb;
  items jsonb := '[]'::jsonb; lines jsonb; unit_cost bigint; product_price bigint;
  cogs bigint; gross bigint; discount bigint; total bigint; sold bigint; stock bigint;
  movement_ids text[] := array[]::text[]; debt_ids text[] := array[]::text[];
  contact_ids text[] := array[]::text[]; paid_sum bigint; old_paid bigint;
begin
  if jsonb_typeof(existing->'products') <> 'array' or jsonb_typeof(incoming->'products') <> 'array'
     or jsonb_typeof(incoming->'contacts') <> 'array' or jsonb_typeof(incoming->'debts') <> 'array'
     or jsonb_typeof(incoming->'movements') <> 'array' then raise exception 'INVALID_PAYLOAD'; end if;

  -- Existing contacts, movements and debts are append-only for non-admins.
  for item in select value from jsonb_array_elements(coalesce(existing->'contacts','[]'::jsonb)) loop
    if not exists(select 1 from jsonb_array_elements(incoming->'contacts') x(value) where x.value->>'id'=item->>'id') then raise exception 'ADMIN_REQUIRED'; end if;
    if (select x.value from jsonb_array_elements(incoming->'contacts') x(value) where x.value->>'id'=item->>'id' limit 1) is distinct from item then raise exception 'HISTORY_IMMUTABLE'; end if;
    contact_ids := array_append(contact_ids,item->>'id');
  end loop;
  for item in select value from jsonb_array_elements(coalesce(existing->'movements','[]'::jsonb)) loop
    if not exists(select 1 from jsonb_array_elements(incoming->'movements') x(value) where x.value->>'id'=item->>'id') then raise exception 'HISTORY_IMMUTABLE'; end if;
    movement_ids := array_append(movement_ids,item->>'id');
  end loop;
  for item in select value from jsonb_array_elements(coalesce(existing->'debts','[]'::jsonb)) loop
    if not exists(select 1 from jsonb_array_elements(incoming->'debts') x(value) where x.value->>'id'=item->>'id') then raise exception 'HISTORY_IMMUTABLE'; end if;
    debt_ids := array_append(debt_ids,item->>'id');
  end loop;

  -- Rebuild inventory from authoritative values and newly appended sales only.
  for item in select value from jsonb_array_elements(existing->'products') loop
    if not exists(select 1 from jsonb_array_elements(incoming->'products') x(value) where x.value->>'id'=item->>'id') then raise exception 'ADMIN_REQUIRED'; end if;
    select coalesce(sum((l.value->>'qty')::bigint),0) into sold
      from jsonb_array_elements(incoming->'movements') m(value)
      cross join lateral jsonb_array_elements(coalesce(m.value->'lines','[]'::jsonb)) l(value)
      where m.value->>'kind'='sale' and l.value->>'productId'=item->>'id' and not(m.value->>'id'=any(movement_ids));
    stock := coalesce((item->>'stock')::bigint,0)-sold;
    if stock<0 then raise exception 'INSUFFICIENT_STOCK'; end if;
    select p.value into item from jsonb_array_elements(existing->'products') p(value) where p.value->>'id'=item->>'id' limit 1;
    item := jsonb_set(item,'{stock}',to_jsonb(stock),true);
    items := items || jsonb_build_array(item);
  end loop;
  for item in select value from jsonb_array_elements(incoming->'products') loop
    if not exists(select 1 from jsonb_array_elements(existing->'products') p(value) where p.value->>'id'=item->>'id') then
      item := jsonb_set(item,'{cost}','0'::jsonb,true); items := items || jsonb_build_array(item);
    end if;
  end loop;
  result := jsonb_set(result,'{products}',items,true);

  -- Keep prior ledger entries exactly as committed. Validate and calculate new entries.
  items := coalesce(existing->'movements','[]'::jsonb);
  for item in select value from jsonb_array_elements(incoming->'movements') loop
    if item->>'id'=any(movement_ids) then continue; end if;
    if item->>'kind'='sale' then
      cogs:=0; gross:=0; lines:='[]'::jsonb;
      for line in select value from jsonb_array_elements(coalesce(item->'lines','[]'::jsonb)) loop
        select p.value into product from jsonb_array_elements(result->'products') p(value) where p.value->>'id'=line->>'productId' limit 1;
        if product is null then raise exception 'PRODUCT_NOT_FOUND'; end if;
        if coalesce((line->>'qty')::bigint,0)<=0 then raise exception 'INVALID_QUANTITY'; end if;
        unit_cost:=coalesce((product->>'cost')::bigint,0); product_price:=coalesce((product->>'price')::bigint,0);
        cogs:=cogs+(line->>'qty')::bigint*unit_cost; gross:=gross+(line->>'qty')::bigint*product_price;
        line:=jsonb_set(line,'{name}',coalesce(product->'name','""'::jsonb),true);
        line:=jsonb_set(line,'{price}',to_jsonb(product_price),true); line:=jsonb_set(line,'{cost}',to_jsonb(unit_cost),true);
        line:=jsonb_set(line,'{unit}',coalesce(product->'unit','"шт."'::jsonb),true); lines:=lines||jsonb_build_array(line);
      end loop;
      discount:=coalesce((item->>'discount')::bigint,0);
      if gross<=0 or discount<0 or discount>=gross then raise exception 'INVALID_DISCOUNT'; end if;
      if item ? 'discountPercent' and round(gross::numeric*(item->>'discountPercent')::numeric/10000)::bigint<>discount then raise exception 'INVALID_DISCOUNT_PERCENT'; end if;
      total:=gross-discount;
      if coalesce((item->>'cash')::bigint,0)<0 or (item->>'cash')::bigint>total then raise exception 'INVALID_PAYMENT'; end if;
      item:=jsonb_set(item,'{revenue}',to_jsonb(total),true); item:=jsonb_set(item,'{cogs}',to_jsonb(cogs),true); item:=jsonb_set(item,'{lines}',lines,true);
    elsif item->>'kind'='expense' then
      if coalesce((item->>'expense')::bigint,0)<=0 or coalesce((item->>'cash')::bigint,0)<>-((item->>'expense')::bigint) then raise exception 'INVALID_EXPENSE'; end if;
      item:=jsonb_set(item,'{revenue}','0'::jsonb,true); item:=jsonb_set(item,'{cogs}','0'::jsonb,true);
    elsif item->>'kind'='payment' then
      if coalesce((item->>'cash')::bigint,0)=0 or coalesce((item->>'revenue')::bigint,0)<>0 or coalesce((item->>'expense')::bigint,0)<>0 then raise exception 'INVALID_PAYMENT'; end if;
      item:=jsonb_set(item,'{cogs}','0'::jsonb,true);
    elsif item->>'kind'='opening' then
      item:=jsonb_set(item,'{cash}','0'::jsonb,true); item:=jsonb_set(item,'{revenue}','0'::jsonb,true); item:=jsonb_set(item,'{cogs}','0'::jsonb,true); item:=jsonb_set(item,'{expense}','0'::jsonb,true);
    else raise exception 'ADMIN_REQUIRED'; end if;
    items:=items||jsonb_build_array(item); movement_ids:=array_append(movement_ids,item->>'id');
  end loop;
  result:=jsonb_set(result,'{movements}',items,true);

  -- Debt identity and original amount are immutable. Paid totals must equal the ledger.
  items:='[]'::jsonb;
  for item in select value from jsonb_array_elements(incoming->'debts') loop
    select p.value into old_item from jsonb_array_elements(coalesce(existing->'debts','[]'::jsonb)) p(value) where p.value->>'id'=item->>'id' limit 1;
    if old_item is not null then
      if item->>'side' is distinct from old_item->>'side' or item->>'total' is distinct from old_item->>'total'
        or item->>'contactId' is distinct from old_item->>'contactId' or item->>'due' is distinct from old_item->>'due'
        or item->>'source' is distinct from old_item->>'source' then raise exception 'HISTORY_IMMUTABLE'; end if;
      old_paid:=coalesce((old_item->>'paid')::bigint,0); paid_sum:=old_paid;
      for line in select m.value from jsonb_array_elements(result->'movements') m(value) where m.value->>'kind'='payment' and m.value->>'debtId'=item->>'id'
        and not exists(select 1 from jsonb_array_elements(coalesce(existing->'movements','[]'::jsonb)) old(value) where old.value->>'id'=m.value->>'id') loop
        paid_sum:=paid_sum+abs((line->>'cash')::bigint);
      end loop;
      if coalesce((item->>'paid')::bigint,-1)<>paid_sum then raise exception 'INVALID_PAYMENT'; end if;
      item:=jsonb_set(old_item,'{paused}',coalesce(item->'paused','false'::jsonb),true);
    else
      if item->>'id' not like '%-debt' or coalesce((item->>'total')::bigint,0)<=0 or coalesce((item->>'paid')::bigint,0)<>0
         or not exists(select 1 from jsonb_array_elements(result->'movements') m(value) where m.value->>'debtId'=item->>'id' and m.value->>'kind' in ('sale','opening')) then raise exception 'INVALID_DEBT'; end if;
    end if;
    items:=items||jsonb_build_array(item);
  end loop;
  result:=jsonb_set(result,'{debts}',items,true);
  return result;
end $$;

create or replace function public.save_store_crm_state(p_payload jsonb, p_expected_updated_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare member public.memberships%rowtype; snapshot public.store_crm_snapshots%rowtype; next_payload jsonb;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into member from public.memberships where user_id=auth.uid() order by created_at limit 1;
  if member.id is null then raise exception 'MEMBERSHIP_REQUIRED'; end if;
  if p_payload is null or jsonb_typeof(p_payload)<>'object' or p_payload->>'version'<>'1' then raise exception 'INVALID_PAYLOAD'; end if;
  select * into snapshot from public.store_crm_snapshots where org_id=member.org_id for update;
  if snapshot.org_id is not null and p_expected_updated_at is distinct from snapshot.updated_at then raise exception 'STALE_STATE'; end if;
  if snapshot.org_id is null then
    if member.role not in ('OWNER','MANAGER') then raise exception 'ADMIN_REQUIRED'; end if;
    next_payload:=p_payload-'activity';
  elsif member.role in ('OWNER','MANAGER') then next_payload:=p_payload-'activity';
  else next_payload:=private.merge_store_crm_sensitive(snapshot.payload,p_payload-'activity'); end if;
  insert into public.store_crm_snapshots(org_id,payload,updated_at,updated_by) values(member.org_id,next_payload,clock_timestamp(),auth.uid())
  on conflict(org_id) do update set payload=excluded.payload,updated_at=excluded.updated_at,updated_by=excluded.updated_by;
  return public.get_store_crm_context();
end $$;
revoke all on function public.save_store_crm_state(jsonb,timestamptz) from public,anon;
grant execute on function public.save_store_crm_state(jsonb,timestamptz) to authenticated;

-- Product images remain publicly readable as product catalog images. Only admins may replace or delete them.
drop policy if exists "Store members update product photos" on storage.objects;
drop policy if exists "Store members delete product photos" on storage.objects;
create policy "Store admins update product photos" on storage.objects for update to authenticated
using (bucket_id='product-photos' and exists(select 1 from public.memberships m where m.user_id=(select auth.uid()) and m.org_id::text=(storage.foldername(name))[1] and m.role in ('OWNER','MANAGER')))
with check (bucket_id='product-photos' and exists(select 1 from public.memberships m where m.user_id=(select auth.uid()) and m.org_id::text=(storage.foldername(name))[1] and m.role in ('OWNER','MANAGER')));
create policy "Store admins delete product photos" on storage.objects for delete to authenticated
using (bucket_id='product-photos' and exists(select 1 from public.memberships m where m.user_id=(select auth.uid()) and m.org_id::text=(storage.foldername(name))[1] and m.role in ('OWNER','MANAGER')));


-- 20260927202520_launch_ledger_validation.sql
alter function private.merge_store_crm_sensitive(jsonb,jsonb) rename to merge_store_crm_sensitive_base;
create or replace function private.merge_store_crm_sensitive(existing jsonb,incoming jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
declare result jsonb; d jsonb; old_d jsonb; m jsonb; amount bigint; new_paid bigint; total bigint; expected bigint;
begin
 result:=private.merge_store_crm_sensitive_base(existing,incoming);
 for d in select value from jsonb_array_elements(result->'debts') loop
  select value into old_d from jsonb_array_elements(coalesce(existing->'debts','[]'::jsonb)) where value->>'id'=d->>'id' limit 1;
  if old_d is null then
   select value into m from jsonb_array_elements(result->'movements') where value->>'debtId'=d->>'id' and value->>'kind'='sale' limit 1;
   if m is not null then
    expected:=coalesce((m->>'revenue')::bigint,0)-coalesce((m->>'cash')::bigint,0);
    if d->>'side'<>'receivable' or coalesce((d->>'total')::bigint,0)<>expected then raise exception 'INVALID_DEBT'; end if;
   elsif not exists(select 1 from jsonb_array_elements(result->'movements') where value->>'debtId'=d->>'id' and value->>'kind'='opening') then raise exception 'INVALID_DEBT'; end if;
  end if;
 end loop;
 for m in select value from jsonb_array_elements(result->'movements') where value->>'kind'='payment' loop
  select value into d from jsonb_array_elements(result->'debts') where value->>'id'=m->>'debtId' limit 1;
  if d is null then raise exception 'INVALID_PAYMENT'; end if;
  amount:=abs(coalesce((m->>'cash')::bigint,0));
  if amount<=0 or (d->>'side'='receivable' and coalesce((m->>'cash')::bigint,0)<=0) or (d->>'side'='payable' and coalesce((m->>'cash')::bigint,0)>=0) then raise exception 'INVALID_PAYMENT'; end if;
  select coalesce((value->>'total')::bigint,0) into total from jsonb_array_elements(result->'debts') where value->>'id'=d->>'id';
  select coalesce((value->>'paid')::bigint,0) into new_paid from jsonb_array_elements(result->'debts') where value->>'id'=d->>'id';
  if new_paid>total then raise exception 'OVERPAYMENT'; end if;
 end loop;
 return result;
end $$;


-- 20260927202824_validate_sale_debt_linkage.sql
create or replace function private.merge_store_crm_sensitive(existing jsonb,incoming jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
declare result jsonb; d jsonb; old_d jsonb; m jsonb; amount bigint; new_paid bigint; total bigint; expected bigint;
begin
 result:=private.merge_store_crm_sensitive_base(existing,incoming);
 for m in select value from jsonb_array_elements(result->'movements') where value->>'kind'='sale' loop
  expected:=coalesce((m->>'revenue')::bigint,0)-coalesce((m->>'cash')::bigint,0);
  if expected>0 and (m->>'debtId' is null or not exists(select 1 from jsonb_array_elements(result->'debts') where value->>'id'=m->>'debtId' and coalesce((value->>'total')::bigint,0)=expected and value->>'side'='receivable')) then raise exception 'INVALID_DEBT'; end if;
  if expected=0 and m->>'debtId' is not null and exists(select 1 from jsonb_array_elements(result->'debts') where value->>'id'=m->>'debtId') then raise exception 'INVALID_DEBT'; end if;
 end loop;
 for d in select value from jsonb_array_elements(result->'debts') loop
  select value into old_d from jsonb_array_elements(coalesce(existing->'debts','[]'::jsonb)) where value->>'id'=d->>'id' limit 1;
  if old_d is null then
   select value into m from jsonb_array_elements(result->'movements') where value->>'debtId'=d->>'id' and value->>'kind'='sale' limit 1;
   if m is not null then
    expected:=coalesce((m->>'revenue')::bigint,0)-coalesce((m->>'cash')::bigint,0);
    if d->>'side'<>'receivable' or coalesce((d->>'total')::bigint,0)<>expected then raise exception 'INVALID_DEBT'; end if;
   elsif not exists(select 1 from jsonb_array_elements(result->'movements') where value->>'debtId'=d->>'id' and value->>'kind'='opening') then raise exception 'INVALID_DEBT'; end if;
  end if;
 end loop;
 for m in select value from jsonb_array_elements(result->'movements') where value->>'kind'='payment' loop
  select value into d from jsonb_array_elements(result->'debts') where value->>'id'=m->>'debtId' limit 1;
  if d is null then raise exception 'INVALID_PAYMENT'; end if;
  amount:=abs(coalesce((m->>'cash')::bigint,0));
  if amount<=0 or (d->>'side'='receivable' and coalesce((m->>'cash')::bigint,0)<=0) or (d->>'side'='payable' and coalesce((m->>'cash')::bigint,0)>=0) then raise exception 'INVALID_PAYMENT'; end if;
  select coalesce((value->>'total')::bigint,0) into total from jsonb_array_elements(result->'debts') where value->>'id'=d->>'id';
  select coalesce((value->>'paid')::bigint,0) into new_paid from jsonb_array_elements(result->'debts') where value->>'id'=d->>'id';
  if new_paid>total then raise exception 'OVERPAYMENT'; end if;
 end loop;
 return result;
end $$;


-- 20260927203913_store_command_api.sql
-- All money writes now accept commands, never a client supplied snapshot.
create table private.store_commands (
 org_id uuid not null references public.organizations(id) on delete cascade,
 id text not null, actor_id uuid references auth.users(id) on delete set null,
 at timestamptz not null default now(), command jsonb not null,
 primary key(org_id,id)
);
alter table private.store_commands enable row level security;
revoke all on private.store_commands from public,anon,authenticated;
create index store_commands_actor_idx on private.store_commands(actor_id);
create table private.store_backups (
 id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id) on delete cascade,
 at timestamptz not null default now(), payload jsonb not null, reason text not null
);
create index store_backups_org_at_idx on private.store_backups(org_id,at desc);
alter table private.store_backups enable row level security;
revoke all on private.store_backups from public,anon,authenticated;

create or replace function private.store_member() returns public.memberships
language plpgsql stable set search_path='' as $$
declare m public.memberships; n integer;
begin
 if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
 select count(*) into n from public.memberships where user_id=auth.uid();
 if n=0 then raise exception 'MEMBERSHIP_REQUIRED'; end if;
 if n<>1 then raise exception 'MULTIPLE_STORES_NOT_SUPPORTED'; end if;
 select * into m from public.memberships where user_id=auth.uid(); return m;
end $$;
create or replace function private.crm_number(v jsonb, maximum bigint default 100000000000) returns bigint
language plpgsql immutable set search_path='' as $$
begin
 if v is null or jsonb_typeof(v)<>'number' or v::text !~ '^[0-9]+$' then raise exception 'INVALID_NUMBER'; end if;
 if v::numeric>maximum then raise exception 'NUMBER_TOO_LARGE'; end if;
 return v::text::bigint;
end $$;
create or replace function private.crm_due(v text) returns text
language plpgsql immutable set search_path='' as $$
begin
 if v is null or v !~ '^\d{4}-\d{2}-\d{2}$' or to_char(v::date,'YYYY-MM-DD')<>v then raise exception 'INVALID_DATE'; end if; return v;
end $$;
create or replace function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare kind text:=c->>'type'; p jsonb; d jsonb; m jsonb; l jsonb; ls jsonb:='[]';
 pos integer; qty bigint; price bigint; cost bigint; stock bigint; gross bigint:=0; cogs bigint:=0;
 paid bigint; total bigint; discount bigint; rate bigint; cid text:=coalesce(c->>'contactId','');
 customer text; doc text; new_debt jsonb; tmp jsonb; code text;
begin
 if jsonb_typeof(c) is distinct from 'object' or op is null or length(op) not between 1 and 128 then raise exception 'INVALID_COMMAND'; end if;
 if kind in ('productUpdate','productArchive','productPhoto','purchase') and not is_admin then raise exception 'ADMIN_REQUIRED'; end if;
 if kind in ('sale','purchase','debt') and cid<>'' and not exists(select 1 from jsonb_array_elements(s->'contacts') x where x->>'id'=cid) then raise exception 'CONTACT_NOT_FOUND'; end if;
 if kind in ('product','productUpdate') then
  p:=c->'product'; code:=trim(coalesce(p->>'code',''));
  if coalesce(length(trim(p->>'name')),0) not between 1 and 200 or coalesce(length(p->>'id'),0) not between 1 and 128 or length(code)>512 then raise exception 'INVALID_PRODUCT'; end if;
  if exists(select 1 from jsonb_array_elements(s->'products') x where x->>'id'<>p->>'id' and code<>'' and x->>'code'=code) then raise exception 'DUPLICATE_CODE'; end if;
  price:=private.crm_number(p->'price'); cost:=case when is_admin then private.crm_number(p->'cost') else 0 end;
  stock:=private.crm_number(p->'stock',1000000); perform private.crm_number(p->'minimum',1000000);
  if length(coalesce(nullif(trim(p->>'unit'),''),'шт.'))>16 then raise exception 'INVALID_UNIT'; end if;
  p:=jsonb_build_object('id',p->>'id','name',trim(p->>'name'),'code',code,'category',left(coalesce(p->>'category','Прочее'),100),'price',price,'cost',cost,'stock',stock,'minimum',case when is_admin then (p->>'minimum')::bigint else 3 end,'unit',coalesce(nullif(trim(p->>'unit'),''),'шт.')) || case when p->>'photoUri' is not null then jsonb_build_object('photoUri',p->>'photoUri') else '{}'::jsonb end;
  select ordinality::int-1 into pos from jsonb_array_elements(s->'products') with ordinality x(value,ordinality) where value->>'id'=p->>'id';
  if kind='product' then
   if pos is not null then raise exception 'PRODUCT_EXISTS'; end if;
   s:=jsonb_set(s,'{products}',(s->'products')||jsonb_build_array(p));
  else
   if pos is null then raise exception 'PRODUCT_NOT_FOUND'; end if;
   p:=p||jsonb_build_object('archived',coalesce(s#>array['products',pos::text,'archived'],'false'::jsonb));
   s:=jsonb_set(s,array['products',pos::text],p);
  end if;
 elsif kind in ('productArchive','productPhoto','purchase') then
  select value,ordinality::int-1 into p,pos from jsonb_array_elements(s->'products') with ordinality x(value,ordinality) where value->>'id'=c->>'productId';
  if p is null then raise exception 'PRODUCT_NOT_FOUND'; end if;
  if kind='productArchive' then
   if jsonb_typeof(c->'archived') is distinct from 'boolean' then raise exception 'INVALID_COMMAND'; end if;
   p:=jsonb_set(p,'{archived}',c->'archived');
  elsif kind='productPhoto' then
   p:=p-'photoUri'; if c->>'photoUri' is not null then p:=p||jsonb_build_object('photoUri',c->>'photoUri'); end if;
  else
   qty:=private.crm_number(c->'qty',1000000); if qty=0 then raise exception 'INVALID_QUANTITY'; end if;
   cost:=private.crm_number(c->'cost'); total:=qty*cost; perform private.crm_number(to_jsonb(total));
   paid:=private.crm_number(c->'paid'); if paid>total then raise exception 'OVERPAYMENT'; end if;
   stock:=(p->>'stock')::bigint; if stock+qty>1000000 then raise exception 'INVALID_QUANTITY'; end if;
   p:=jsonb_set(jsonb_set(p,'{cost}',to_jsonb(round((stock*(p->>'cost')::numeric+total)/(stock+qty))::bigint)),'{stock}',to_jsonb(stock+qty));
   if paid<total then
    if cid='' then raise exception 'CONTACT_REQUIRED'; end if;
    new_debt:=jsonb_build_object('id',op||'-debt','contactId',cid,'side','payable','total',total-paid,'paid',0,'due',private.crm_due(c->>'due'),'paused',false,'source','Закупка '||(p->>'name'));
   end if;
   m:=jsonb_build_object('kind','purchase','title','Приёмка · '||(p->>'name'),'cash',-paid,'category','Закупка','debtId',case when paid<total then op||'-debt' end,'lines',jsonb_build_array(jsonb_build_object('productId',p->>'id','name',p->>'name','qty',qty,'price',cost,'cost',cost,'unit',p->>'unit')));
  end if;
  s:=jsonb_set(s,array['products',pos::text],p);
 elsif kind='contact' then
  p:=c->'contact'; if coalesce(length(trim(p->>'name')),0) not between 1 and 120 or coalesce(p->>'phone','') !~ '^\+[1-9][0-9]{7,14}$' or coalesce(length(p->>'id'),0) not between 1 and 128 then raise exception 'INVALID_CONTACT'; end if;
  if exists(select 1 from jsonb_array_elements(s->'contacts') x where x->>'id'=p->>'id' or x->>'phone'=p->>'phone') then raise exception 'CONTACT_EXISTS'; end if;
  p:=jsonb_build_object('id',p->>'id','name',trim(p->>'name'),'phone',p->>'phone','note',left(coalesce(p->>'note',''),1000),'whatsappConsent',false);
  s:=jsonb_set(s,'{contacts}',(s->'contacts')||jsonb_build_array(p));
 elsif kind='contactConsent' then
  if not is_admin then raise exception 'ADMIN_REQUIRED'; end if;
  if jsonb_typeof(c->'consent') is distinct from 'boolean' then raise exception 'INVALID_COMMAND'; end if;
  select value,ordinality::int-1 into p,pos from jsonb_array_elements(s->'contacts') with ordinality x(value,ordinality) where value->>'id'=c->>'contactId';
  if p is null then raise exception 'CONTACT_NOT_FOUND'; end if;
  p:=p||jsonb_build_object('whatsappConsent',c->'consent','consentAt',stamp);
  s:=jsonb_set(s,array['contacts',pos::text],p);
 elsif kind='sale' then
  if jsonb_typeof(c->'lines') is distinct from 'array' or jsonb_array_length(c->'lines') not between 1 and 500 then raise exception 'INVALID_LINES'; end if;
  for l in select value from jsonb_array_elements(c->'lines') loop
   qty:=private.crm_number(l->'qty',1000000); if qty=0 then raise exception 'INVALID_QUANTITY'; end if;
  end loop;
  for l in select jsonb_build_object('productId',value->>'productId','qty',sum((value->>'qty')::bigint)) from jsonb_array_elements(c->'lines') group by value->>'productId' loop
   select value,ordinality::int-1 into p,pos from jsonb_array_elements(s->'products') with ordinality x(value,ordinality) where value->>'id'=l->>'productId';
   if p is null or coalesce((p->>'archived')::boolean,false) then raise exception 'PRODUCT_NOT_FOUND'; end if;
   qty:=private.crm_number(l->'qty',1000000); stock:=(p->>'stock')::bigint;
   if qty>stock then raise exception 'INSUFFICIENT_STOCK'; end if;
   price:=(p->>'price')::bigint; cost:=(p->>'cost')::bigint; gross:=gross+qty*price; cogs:=cogs+qty*cost;
   ls:=ls||jsonb_build_array(jsonb_build_object('productId',p->>'id','name',p->>'name','qty',qty,'price',price,'cost',cost,'unit',coalesce(p->>'unit','шт.')));
   s:=jsonb_set(s,array['products',pos::text,'stock'],to_jsonb(stock-qty));
  end loop;
  perform private.crm_number(to_jsonb(gross)); perform private.crm_number(to_jsonb(cogs));
  discount:=private.crm_number(coalesce(c->'discount','0')); rate:=private.crm_number(coalesce(c->'discountPercent','0'),10000);
  if c ? 'discountPercent' and round(gross::numeric*rate/10000)::bigint<>discount then raise exception 'INVALID_DISCOUNT_PERCENT'; end if;
  total:=gross-discount; if total<=0 then raise exception 'INVALID_DISCOUNT'; end if;
  paid:=private.crm_number(c->'paid'); if paid>total then raise exception 'OVERPAYMENT'; end if;
  if c ? 'expectedTotal' and private.crm_number(c->'expectedTotal')<>total then raise exception 'PRICE_CHANGED'; end if;
  customer:=trim(coalesce(nullif(c->>'customerName',''),(select x->>'name' from jsonb_array_elements(s->'contacts') x where x->>'id'=cid),''));
  if length(customer)>120 then raise exception 'INVALID_NAME'; end if;
  select 'ПР-'||lpad((count(*)+1)::text,6,'0') into doc from jsonb_array_elements(s->'movements') x where x->>'kind'='sale';
  if paid<total then new_debt:=jsonb_build_object('id',op||'-debt','contactId',cid,'side','receivable','total',total-paid,'paid',0,'due',private.crm_due(c->>'due'),'paused',false,'source',doc,'customerName',customer); end if;
  m:=jsonb_build_object('kind','sale','title','Продажа · '||doc,'cash',paid,'revenue',total,'cogs',cogs,'discount',discount,'discountPercent',case when c ? 'discountPercent' then rate end,'paymentMethod',coalesce(c->>'paymentMethod','cash'),'category','Продажи','lines',ls,'customerName',customer,'documentNumber',doc,'debtId',case when paid<total then op||'-debt' end);
 elsif kind='expense' then
  total:=private.crm_number(c->'amount'); if total=0 or coalesce(length(trim(c->>'category')),0)=0 then raise exception 'INVALID_EXPENSE'; end if;
  m:=jsonb_build_object('kind','expense','title',left(coalesce(nullif(trim(c->>'note'),''),c->>'category'),200),'cash',-total,'expense',total,'category',left(trim(c->>'category'),100));
 elsif kind='debt' then
  total:=private.crm_number(c->'amount'); if total=0 or cid='' or coalesce(c->>'side','') not in ('receivable','payable') then raise exception 'INVALID_DEBT'; end if;
  new_debt:=jsonb_build_object('id',op||'-debt','contactId',cid,'side',c->>'side','total',total,'paid',0,'due',private.crm_due(c->>'due'),'paused',false,'source','Начальный долг');
  m:=jsonb_build_object('kind','opening','title','Внесён начальный долг','debtId',op||'-debt');
 elsif kind in ('payment','pause') then
  select value,ordinality::int-1 into d,pos from jsonb_array_elements(s->'debts') with ordinality x(value,ordinality) where value->>'id'=c->>'debtId';
  if d is null then raise exception 'DEBT_NOT_FOUND'; end if;
  if kind='pause' then d:=jsonb_set(d,'{paused}',to_jsonb(not coalesce((d->>'paused')::boolean,false)));
  else
   paid:=private.crm_number(c->'amount'); if paid=0 or paid>(d->>'total')::bigint-(d->>'paid')::bigint then raise exception 'OVERPAYMENT'; end if;
   d:=jsonb_set(d,'{paid}',to_jsonb((d->>'paid')::bigint+paid));
   m:=jsonb_build_object('kind','payment','title',case when d->>'side'='receivable' then 'Погашение долга клиента' else 'Оплата нашего долга' end,'cash',case when d->>'side'='receivable' then paid else -paid end,'paymentMethod',coalesce(c->>'paymentMethod','cash'),'debtId',d->>'id');
  end if;
  s:=jsonb_set(s,array['debts',pos::text],d);
 else raise exception 'UNKNOWN_COMMAND'; end if;
 if m is not null then
  if m ? 'paymentMethod' and m->>'paymentMethod' not in ('cash','transfer') then raise exception 'INVALID_PAYMENT_METHOD'; end if;
  m:=jsonb_strip_nulls(jsonb_build_object('id',op,'at',stamp,'cash',0,'revenue',0,'cogs',0,'expense',0,'category','Прочее')||m);
  s:=jsonb_set(s,'{movements}',(s->'movements')||jsonb_build_array(m));
 end if;
 if new_debt is not null then s:=jsonb_set(s,'{debts}',(s->'debts')||jsonb_build_array(new_debt)); end if;
 return jsonb_set(s-'activity','{processed}',coalesce(s->'processed','[]')||to_jsonb(op));
end $$;

create or replace function public.execute_store_command(p_command jsonb,p_id text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare member public.memberships; snap public.store_crm_snapshots; prior jsonb; result jsonb; p jsonb;
begin
 member:=private.store_member();
 perform 1 from public.organizations where id=member.org_id for update;
 member:=private.store_member(); -- Recheck after lock: concurrent access revocations take effect.
 select * into snap from public.store_crm_snapshots where org_id=member.org_id for update;
 if snap.org_id is null then raise exception 'STORE_NOT_INITIALIZED'; end if;
 select command into prior from private.store_commands where org_id=member.org_id and id=p_id;
 if prior is not null then
  if prior is distinct from p_command then raise exception 'OPERATION_ID_CONFLICT'; end if;
  return public.get_store_crm_context();
 end if;
 if snap.payload->'processed' ? p_id then raise exception 'OPERATION_ID_CONFLICT'; end if;
 -- Photo references must refer to an uploaded file within this store.
 p:=case when p_command->>'type' in ('product','productUpdate') then p_command->'product' else p_command end;
 if p->>'photoUri' is not null and (p->>'photoUri' not like 'storage://' || member.org_id::text || '/%' or not exists(select 1 from storage.objects where bucket_id='product-photos' and name=substring(p->>'photoUri' from 11))) then raise exception 'INVALID_PHOTO'; end if;
 result:=private.apply_store_command(snap.payload,p_command,p_id,clock_timestamp(),member.role in ('OWNER','MANAGER'));
 if not exists(select 1 from private.store_backups where org_id=member.org_id and at>now()-interval '1 hour') then
  insert into private.store_backups(org_id,payload,reason) values(member.org_id,snap.payload,'automatic');
 end if;
 insert into private.store_commands(org_id,id,actor_id,command) values(member.org_id,p_id,auth.uid(),p_command);
 update public.store_crm_snapshots set payload=result,updated_at=clock_timestamp(),updated_by=auth.uid() where org_id=member.org_id;
 return public.get_store_crm_context();
end $$;
revoke all on function public.execute_store_command(jsonb,text) from public,anon;
grant execute on function public.execute_store_command(jsonb,text) to authenticated;
-- Retire the vulnerable whole-snapshot write API, including for admins.
revoke all on function public.save_store_crm_state(jsonb,timestamptz) from public,anon,authenticated;

create or replace function public.initialize_store() returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.memberships;
begin
 m:=private.store_member(); if m.role not in ('OWNER','MANAGER') then raise exception 'ADMIN_REQUIRED'; end if;
 perform 1 from public.organizations where id=m.org_id for update;
 insert into public.store_crm_snapshots(org_id,payload,updated_by) values(m.org_id,jsonb_build_object('version',1,'name','Mobipart','products','[]'::jsonb,'contacts','[]'::jsonb,'debts','[]'::jsonb,'movements','[]'::jsonb,'processed','[]'::jsonb),auth.uid()) on conflict do nothing;
 return public.get_store_crm_context();
end $$;
revoke all on function public.initialize_store() from public,anon;
grant execute on function public.initialize_store() to authenticated;

-- Preserve the complete state before each restore; no accounts or files are removed.
create or replace function public.store_backup(p_action text,p_id uuid default null,p_expected timestamptz default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare m public.memberships; snap public.store_crm_snapshots; body jsonb;
begin
 m:=private.store_member(); perform 1 from public.organizations where id=m.org_id for update; m:=private.store_member();
 if m.role not in ('OWNER','MANAGER') then raise exception 'ADMIN_REQUIRED'; end if;
 select * into snap from public.store_crm_snapshots where org_id=m.org_id for update;
 if p_action='create' then
  insert into private.store_backups(org_id,payload,reason) values(m.org_id,snap.payload,'manual');
 elsif p_action='restore' then
  if snap.updated_at is distinct from p_expected then raise exception 'STALE_STATE'; end if;
  select payload into body from private.store_backups where org_id=m.org_id and id=p_id;
  if body is null then raise exception 'BACKUP_NOT_FOUND'; end if;
  insert into private.store_backups(org_id,payload,reason) values(m.org_id,snap.payload,'before_restore');
  insert into private.store_commands(org_id,id,actor_id,command) values(m.org_id,gen_random_uuid()::text,auth.uid(),jsonb_build_object('type','restore','backupId',p_id));
  update public.store_crm_snapshots set payload=body,updated_at=clock_timestamp(),updated_by=auth.uid() where org_id=m.org_id;
 elsif p_action<>'list' then raise exception 'INVALID_COMMAND'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',id,'at',at,'reason',reason) order by at desc) from (select * from private.store_backups where org_id=m.org_id order by at desc limit 100) b),'[]'::jsonb);
end $$;
revoke all on function public.store_backup(text,uuid,timestamptz) from public,anon;
grant execute on function public.store_backup(text,uuid,timestamptz) to authenticated;

create or replace function public.store_staff(p_action text default 'list',p_user uuid default null,p_role text default 'CASHIER') returns jsonb
language plpgsql security definer set search_path='' as $$
declare m public.memberships; target public.memberships;
begin
 m:=private.store_member(); perform 1 from public.organizations where id=m.org_id for update; m:=private.store_member();
 if m.role not in ('OWNER','MANAGER') then raise exception 'ADMIN_REQUIRED'; end if;
 if p_action<>'list' then
  if p_user is null or p_user=auth.uid() or p_role not in ('MANAGER','CASHIER') then raise exception 'INVALID_STAFF_CHANGE'; end if;
  select * into target from public.memberships where org_id=m.org_id and user_id=p_user for update;
  if target.role='OWNER' then raise exception 'OWNER_PROTECTED'; end if;
  if p_action='add' then
   if exists(select 1 from public.memberships where user_id=p_user) then raise exception 'ALREADY_MEMBER'; end if;
   insert into public.memberships(user_id,org_id,role) values(p_user,m.org_id,p_role);
  elsif p_action='role' then
   if target.id is null then raise exception 'MEMBERSHIP_REQUIRED'; end if;
   update public.memberships set role=p_role where id=target.id;
  elsif p_action='remove' then
   if target.id is null then raise exception 'MEMBERSHIP_REQUIRED'; end if;
   delete from public.memberships where id=target.id;
  else raise exception 'INVALID_COMMAND'; end if;
  insert into private.store_commands(org_id,id,actor_id,command) values(m.org_id,gen_random_uuid()::text,auth.uid(),jsonb_build_object('type','staff','action',p_action,'userId',p_user,'role',p_role));
 end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',x.user_id,'email',u.email,'role',x.role) order by x.created_at) from public.memberships x join auth.users u on u.id=x.user_id where x.org_id=m.org_id),'[]'::jsonb);
end $$;
revoke all on function public.store_staff(text,uuid,text) from public,anon;
grant execute on function public.store_staff(text,uuid,text) to authenticated;

-- New files are immutable so a restored backup keeps the correct photo.
update storage.buckets set public=false where id='product-photos';
drop policy if exists "Store admins update product photos" on storage.objects;
drop policy if exists "Store admins delete product photos" on storage.objects;
create index if not exists memberships_org_idx on public.memberships(org_id);
create index if not exists store_snapshot_actor_idx on public.store_crm_snapshots(updated_by);
create index if not exists store_activity_actor_idx on private.store_crm_activity(actor_id);
revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
revoke all on function private.store_member() from public,anon,authenticated;
revoke all on function private.crm_number(jsonb,bigint) from public,anon,authenticated;
revoke all on function private.crm_due(text) from public,anon,authenticated;

create or replace function private.audit_store_crm_snapshot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_payload jsonb := coalesce(old.payload, '{}'::jsonb);
  new_payload jsonb := coalesce(new.payload, '{}'::jsonb);
  item jsonb;
  old_item jsonb;
  contact jsonb;
  changes jsonb;
  field_name text;
  actor text;
  entity_name text;
begin
  if tg_op = 'INSERT' then old_payload := '{}'::jsonb; end if;
  select coalesce(u.email, new.updated_by::text) into actor
  from auth.users u where u.id = new.updated_by;
  actor := coalesce(actor, new.updated_by::text, 'Пользователь');

  -- Product changes are generated from the committed snapshot, never from a
  -- client-supplied audit object. Purchase costs are redacted from non-admin responses.
  for item in select value from jsonb_array_elements(coalesce(new_payload->'products', '[]'::jsonb)) loop
    select value into old_item
    from jsonb_array_elements(coalesce(old_payload->'products', '[]'::jsonb))
    where value->>'id' = item->>'id' limit 1;
    changes := '{}'::jsonb;
    if old_item is null then
      foreach field_name in array array['name','code','category','price','cost','stock','minimum','unit','archived'] loop
        changes := changes || jsonb_build_object(
          case field_name when 'name' then 'Название' when 'code' then 'Код / QR'
            when 'category' then 'Категория' when 'price' then 'Цена продажи' when 'cost' then 'Закупочная цена'
            when 'stock' then 'Остаток' when 'minimum' then 'Минимальный остаток'
            when 'unit' then 'Единица' else 'Статус' end,
          jsonb_build_object('after', item->field_name));
      end loop;
      if item ? 'photoUri' then changes := changes || jsonb_build_object('Фото',jsonb_build_object('after','добавлено')); end if;
      insert into private.store_crm_activity(org_id,at,actor_id,actor_label,entity_type,entity_id,entity_name,action,changes)
      values(new.org_id,new.updated_at,new.updated_by,actor,'product',item->>'id',coalesce(item->>'name','Товар'),'Создан товар',changes);
    else
      foreach field_name in array array['name','code','category','price','cost','stock','minimum','unit','archived','photoUri'] loop
        if old_item->field_name is distinct from item->field_name then
          changes := changes || jsonb_build_object(
            case field_name when 'name' then 'Название' when 'code' then 'Код / QR'
              when 'category' then 'Категория' when 'price' then 'Цена продажи' when 'cost' then 'Закупочная цена'
              when 'stock' then 'Остаток' when 'minimum' then 'Минимальный остаток'
              when 'unit' then 'Единица' when 'archived' then 'Статус' else 'Фото' end,
            jsonb_build_object('before',old_item->field_name,'after',item->field_name));
        end if;
      end loop;
      if changes <> '{}'::jsonb then
        entity_name := coalesce(item->>'name', old_item->>'name', 'Товар');
        insert into private.store_crm_activity(org_id,at,actor_id,actor_label,entity_type,entity_id,entity_name,action,changes)
        values(new.org_id,new.updated_at,new.updated_by,actor,'product',item->>'id',entity_name,
          case when coalesce((item->>'archived')::boolean,false) and not coalesce((old_item->>'archived')::boolean,false)
            then 'Убран из каталога' when not coalesce((item->>'archived')::boolean,false) and coalesce((old_item->>'archived')::boolean,false)
            then 'Возвращён в каталог' else 'Изменён товар' end,changes);
      end if;
    end if;
    old_item := null;
  end loop;

  -- Record debt creation, repayment, due-date and reminder changes.
  for item in select value from jsonb_array_elements(coalesce(new_payload->'debts', '[]'::jsonb)) loop
    select value into old_item
    from jsonb_array_elements(coalesce(old_payload->'debts', '[]'::jsonb))
    where value->>'id' = item->>'id' limit 1;
    select value into contact from jsonb_array_elements(coalesce(new_payload->'contacts', '[]'::jsonb))
      where value->>'id' = item->>'contactId' limit 1;
    entity_name := coalesce(item->>'customerName',contact->>'name',item->>'source','Долг');
    changes := '{}'::jsonb;
    if old_item is null then
      foreach field_name in array array['side','total','paid','due','paused'] loop
        changes := changes || jsonb_build_object(
          case field_name when 'side' then 'Вид долга' when 'total' then 'Сумма'
            when 'paid' then 'Оплачено' when 'due' then 'Срок оплаты' else 'Напоминание' end,
          jsonb_build_object('after',item->field_name));
      end loop;
      insert into private.store_crm_activity(org_id,at,actor_id,actor_label,entity_type,entity_id,entity_name,action,changes)
      values(new.org_id,new.updated_at,new.updated_by,actor,'debt',item->>'id',entity_name,'Создан долг',changes);
    else
      foreach field_name in array array['side','total','paid','due','paused'] loop
        if old_item->field_name is distinct from item->field_name then
          changes := changes || jsonb_build_object(
            case field_name when 'side' then 'Вид долга' when 'total' then 'Сумма'
              when 'paid' then 'Оплачено' when 'due' then 'Срок оплаты' else 'Напоминание' end,
            jsonb_build_object('before',old_item->field_name,'after',item->field_name));
        end if;
      end loop;
      if changes <> '{}'::jsonb then
        insert into private.store_crm_activity(org_id,at,actor_id,actor_label,entity_type,entity_id,entity_name,action,changes)
        values(new.org_id,new.updated_at,new.updated_by,actor,'debt',item->>'id',entity_name,'Изменён долг',changes);
      end if;
    end if;
    old_item := null;
    contact := null;
  end loop;
  return new;
end;
$$;
revoke all on function private.audit_store_crm_snapshot() from public, anon, authenticated;
drop trigger if exists store_crm_snapshot_audit on public.store_crm_snapshots;
create trigger store_crm_snapshot_audit
after insert or update of payload on public.store_crm_snapshots
for each row execute function private.audit_store_crm_snapshot();


create or replace function public.get_store_crm_context()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.memberships%rowtype;
  snapshot public.store_crm_snapshots%rowtype;
  state jsonb;
  activity jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  member := private.store_member();
  if member.id is null then raise exception 'MEMBERSHIP_REQUIRED'; end if;
  select * into snapshot from public.store_crm_snapshots where org_id = member.org_id;
  state := snapshot.payload;
  if state is not null and member.role not in ('OWNER', 'MANAGER') then
    state := private.redact_store_crm_payload(state);
  end if;
  select coalesce(jsonb_agg(row_to_json(rows)::jsonb order by rows.id desc),'[]'::jsonb) into activity
  from (
    select id, at, actor_id as "actorId", actor_label as "actorLabel", entity_type as "entityType",
      entity_id as "entityId", entity_name as "entityName", action, case when member.role in ('OWNER','MANAGER') then changes else changes-'Закупочная цена' end as changes
    from private.store_crm_activity where org_id=member.org_id order by id desc limit 250
  ) rows;
  if state is not null then state := jsonb_set(state,'{activity}',activity,true); end if;
  return jsonb_build_object(
    'orgId', member.org_id,
    'role', case when member.role in ('OWNER', 'MANAGER') then 'admin' else 'user' end,
    'payload', state,
    'activity', activity,
    'updatedAt', snapshot.updated_at
  );
end;
$$;



-- 20260927204958_store_whatsapp.sql
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create table private.store_whatsapp (
 org_id uuid primary key references public.organizations(id) on delete cascade,
 enabled boolean not null default false, phone_id text not null, template text not null,
 language text not null, api_version text not null, secret_id uuid not null references vault.secrets(id)
);
create table private.store_reminder_jobs (
 id uuid primary key default gen_random_uuid(), org_id uuid not null references public.organizations(id) on delete cascade,
 debt_id text not null, day date not null, status text not null default 'sending', at timestamptz not null default now(),
 provider_id text, error_code text, unique(org_id,debt_id,day)
);
alter table private.store_whatsapp enable row level security;
alter table private.store_reminder_jobs enable row level security;
revoke all on private.store_whatsapp,private.store_reminder_jobs from public,anon,authenticated;
create index store_whatsapp_secret_idx on private.store_whatsapp(secret_id);
create index store_reminder_org_at_idx on private.store_reminder_jobs(org_id,at desc);
select vault.create_secret(gen_random_uuid()::text||gen_random_uuid()::text,'crm-whatsapp-worker');
create or replace function public.store_whatsapp_settings(p_config jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare m public.memberships; cfg private.store_whatsapp; secret uuid;
begin
 m:=private.store_member(); perform 1 from public.organizations where id=m.org_id for update; m:=private.store_member();
 if m.role not in ('OWNER','MANAGER') then raise exception 'ADMIN_REQUIRED'; end if;
 select * into cfg from private.store_whatsapp where org_id=m.org_id;
 if p_config is not null then
  if coalesce(p_config->>'phoneId','') !~ '^[0-9]{5,30}$' or coalesce(p_config->>'template','') !~ '^[a-z0-9_]{1,100}$' or coalesce(p_config->>'language','') !~ '^[a-z]{2}(_[A-Z]{2})?$' or coalesce(p_config->>'apiVersion','') !~ '^v[0-9]{2}\.0$' or jsonb_typeof(p_config->'enabled') is distinct from 'boolean' then raise exception 'INVALID_WHATSAPP_CONFIG'; end if;
  secret:=cfg.secret_id;
  if coalesce(p_config->>'token','')<>'' then
   if length(p_config->>'token') not between 20 and 4096 then raise exception 'INVALID_TOKEN'; end if;
   if secret is null then select vault.create_secret(p_config->>'token') into secret;
   else perform vault.update_secret(secret,p_config->>'token'); end if;
  end if;
  if secret is null then raise exception 'TOKEN_REQUIRED'; end if;
  insert into private.store_whatsapp values(m.org_id,(p_config->>'enabled')::boolean,p_config->>'phoneId',p_config->>'template',p_config->>'language',p_config->>'apiVersion',secret)
  on conflict(org_id) do update set enabled=excluded.enabled,phone_id=excluded.phone_id,template=excluded.template,language=excluded.language,api_version=excluded.api_version,secret_id=excluded.secret_id;
  select * into cfg from private.store_whatsapp where org_id=m.org_id;
 end if;
 return jsonb_build_object('configured',cfg.org_id is not null,'enabled',coalesce(cfg.enabled,false),'phoneId',cfg.phone_id,'template',cfg.template,'language',cfg.language,'apiVersion',cfg.api_version,'jobs',coalesce((select jsonb_agg(to_jsonb(j)) from(select id,debt_id,day,status,error_code from private.store_reminder_jobs where org_id=m.org_id order by at desc limit 30) j),'[]'::jsonb));
end $$;
revoke all on function public.store_whatsapp_settings(jsonb) from public,anon;
grant execute on function public.store_whatsapp_settings(jsonb) to authenticated;

create or replace function public.claim_store_reminders(p_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare expected text; result jsonb:='[]'; r record; job uuid;
begin
 select decrypted_secret into expected from vault.decrypted_secrets where name='crm-whatsapp-worker';
 if p_key is null or expected is null or p_key<>expected then raise exception 'AUTH_REQUIRED'; end if;
 update private.store_reminder_jobs set status='unknown',error_code='WORKER_INTERRUPTED' where status='sending' and at<now()-interval '15 minutes';
 for r in
  select cfg.*,v.decrypted_secret token,s.payload->>'name' store_name,d.value debt,c.value contact,(now() at time zone o.timezone)::date today
  from private.store_whatsapp cfg join vault.decrypted_secrets v on v.id=cfg.secret_id
  join public.organizations o on o.id=cfg.org_id join public.store_crm_snapshots s on s.org_id=cfg.org_id
  cross join lateral jsonb_array_elements(s.payload->'debts') d(value)
  join lateral jsonb_array_elements(s.payload->'contacts') c(value) on c.value->>'id'=d.value->>'contactId'
  where cfg.enabled and d.value->>'side'='receivable' and (d.value->>'total')::bigint>(d.value->>'paid')::bigint
   and not coalesce((d.value->>'paused')::boolean,false) and coalesce((c.value->>'whatsappConsent')::boolean,false)
   and (d.value->>'due')::date<=(now() at time zone o.timezone)::date
   and extract(hour from now() at time zone o.timezone) between 9 and 17
   and not exists(select 1 from private.store_reminder_jobs j where j.org_id=cfg.org_id and j.debt_id=d.value->>'id' and j.day=(now() at time zone o.timezone)::date)
  limit 25
 loop
  job:=null;
  insert into private.store_reminder_jobs(org_id,debt_id,day) values(r.org_id,r.debt->>'id',r.today) on conflict do nothing returning id into job;
  if job is not null then result:=result||jsonb_build_array(jsonb_build_object('id',job,'token',r.token,'phoneId',r.phone_id,'template',r.template,'language',r.language,'apiVersion',r.api_version,'to',r.contact->>'phone','parameters',jsonb_build_array(r.contact->>'name',r.store_name,(((r.debt->>'total')::numeric-(r.debt->>'paid')::numeric)/100)::text,r.debt->>'due'))); end if;
 end loop;
 return result;
end $$;
create or replace function public.finish_store_reminder(p_id uuid,p_status text,p_provider text default null,p_error text default null) returns void
language plpgsql security definer set search_path='' as $$
begin
 if p_status not in ('accepted','failed','unknown') then raise exception 'INVALID_STATUS'; end if;
 update private.store_reminder_jobs set status=p_status,provider_id=left(p_provider,200),error_code=left(p_error,100) where id=p_id and status='sending';
end $$;
revoke all on function public.claim_store_reminders(text) from public,anon,authenticated;
revoke all on function public.finish_store_reminder(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.claim_store_reminders(text) to service_role;
grant execute on function public.finish_store_reminder(uuid,text,text,text) to service_role;
select cron.schedule('store-whatsapp-reminders','*/15 * * * *',$job$
 select net.http_post(url:='https://mafptemrnlnzjjlvprfs.supabase.co/functions/v1/store-reminders',headers:=jsonb_build_object('Content-Type','application/json','x-schedule-key',(select decrypted_secret from vault.decrypted_secrets where name='crm-whatsapp-worker')),body:='{}'::jsonb,timeout_milliseconds:=60000);
$job$);


-- 20260928042429_redact_purchase_history.sql
-- Users must not infer purchase costs from purchase history.
create or replace function private.redact_store_crm_payload(source jsonb) returns jsonb
language sql immutable set search_path='' as $$
 select jsonb_set(jsonb_set(source,'{products}',
  coalesce((select jsonb_agg(jsonb_set(p.value,'{cost}','0'::jsonb,true) order by p.ord)
    from jsonb_array_elements(coalesce(source->'products','[]'::jsonb)) with ordinality p(value,ord)),'[]'::jsonb)),
  '{movements}',coalesce((select jsonb_agg(
   case when jsonb_typeof(m.value->'lines')='array' then
    jsonb_set(jsonb_set(m.value,'{cogs}','0'::jsonb,true),'{lines}',coalesce((select jsonb_agg(jsonb_set(l.value,'{cost}','0'::jsonb,true) order by l.ord) from jsonb_array_elements(m.value->'lines') with ordinality l(value,ord)),'[]'::jsonb))
   else jsonb_set(m.value,'{cogs}','0'::jsonb,true) end order by m.ord)
   from jsonb_array_elements(coalesce(source->'movements','[]'::jsonb)) with ordinality m(value,ord)
   where m.value->>'kind' is distinct from 'purchase'),'[]'::jsonb))
$$;
revoke all on function private.redact_store_crm_payload(jsonb) from public,anon,authenticated;


-- 20260928042712_protect_product_edit_revision.sql
-- Reject stale full-product edits after concurrent sales or admin changes.
create or replace function private.store_member() returns public.memberships
language plpgsql volatile set search_path='' as $$
declare m public.memberships; n integer;
begin
 if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
 select count(*) into n from public.memberships where user_id=auth.uid();
 if n=0 then raise exception 'MEMBERSHIP_REQUIRED'; end if;
 if n<>1 then raise exception 'MULTIPLE_STORES_NOT_SUPPORTED'; end if;
 select * into m from public.memberships where user_id=auth.uid(); if m.id is null or m.role is null or m.role not in ('OWNER','MANAGER','CASHIER','WAREHOUSEMAN','OBSERVER') then raise exception 'MEMBERSHIP_REQUIRED'; end if; return m;
end $$;
create or replace function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare kind text:=c->>'type'; p jsonb; d jsonb; m jsonb; l jsonb; ls jsonb:='[]';
 pos integer; qty bigint; price bigint; cost bigint; stock bigint; gross bigint:=0; cogs bigint:=0;
 paid bigint; total bigint; discount bigint; rate bigint; cid text:=coalesce(c->>'contactId','');
 customer text; doc text; new_debt jsonb; tmp jsonb; code text;
begin
 if jsonb_typeof(c) is distinct from 'object' or op is null or length(op) not between 1 and 128 then raise exception 'INVALID_COMMAND'; end if;
 if kind in ('productUpdate','productArchive','productPhoto','purchase') and not is_admin then raise exception 'ADMIN_REQUIRED'; end if;
 if kind in ('sale','purchase','debt') and cid<>'' and not exists(select 1 from jsonb_array_elements(s->'contacts') x where x->>'id'=cid) then raise exception 'CONTACT_NOT_FOUND'; end if;
 if kind in ('product','productUpdate') then
  p:=c->'product'; code:=trim(coalesce(p->>'code',''));
  if coalesce(length(trim(p->>'name')),0) not between 1 and 200 or coalesce(length(p->>'id'),0) not between 1 and 128 or length(code)>512 then raise exception 'INVALID_PRODUCT'; end if;
  if exists(select 1 from jsonb_array_elements(s->'products') x where x->>'id'<>p->>'id' and code<>'' and x->>'code'=code) then raise exception 'DUPLICATE_CODE'; end if;
  price:=private.crm_number(p->'price'); cost:=case when is_admin then private.crm_number(p->'cost') else 0 end;
  stock:=private.crm_number(p->'stock',1000000); perform private.crm_number(p->'minimum',1000000);
  if length(coalesce(nullif(trim(p->>'unit'),''),'шт.'))>16 then raise exception 'INVALID_UNIT'; end if;
  p:=jsonb_build_object('id',p->>'id','name',trim(p->>'name'),'code',code,'category',left(coalesce(p->>'category','Прочее'),100),'price',price,'cost',cost,'stock',stock,'minimum',case when is_admin then (p->>'minimum')::bigint else 3 end,'unit',coalesce(nullif(trim(p->>'unit'),''),'шт.')) || case when p->>'photoUri' is not null then jsonb_build_object('photoUri',p->>'photoUri') else '{}'::jsonb end;
  select ordinality::int-1 into pos from jsonb_array_elements(s->'products') with ordinality x(value,ordinality) where value->>'id'=p->>'id';
  if kind='product' then
   if pos is not null then raise exception 'PRODUCT_EXISTS'; end if;
   s:=jsonb_set(s,'{products}',(s->'products')||jsonb_build_array(p));
  else
   if pos is null then raise exception 'PRODUCT_NOT_FOUND'; end if;
   if (c->'expectedProduct') is distinct from (s#>array['products',pos::text]) then raise exception 'PRODUCT_CHANGED'; end if;
   p:=p||jsonb_build_object('archived',coalesce(s#>array['products',pos::text,'archived'],'false'::jsonb));
   s:=jsonb_set(s,array['products',pos::text],p);
  end if;
 elsif kind in ('productArchive','productPhoto','purchase') then
  select value,ordinality::int-1 into p,pos from jsonb_array_elements(s->'products') with ordinality x(value,ordinality) where value->>'id'=c->>'productId';
  if p is null then raise exception 'PRODUCT_NOT_FOUND'; end if;
  if kind='productArchive' then
   if jsonb_typeof(c->'archived') is distinct from 'boolean' then raise exception 'INVALID_COMMAND'; end if;
   p:=jsonb_set(p,'{archived}',c->'archived');
  elsif kind='productPhoto' then
   p:=p-'photoUri'; if c->>'photoUri' is not null then p:=p||jsonb_build_object('photoUri',c->>'photoUri'); end if;
  else
   qty:=private.crm_number(c->'qty',1000000); if qty=0 then raise exception 'INVALID_QUANTITY'; end if;
   cost:=private.crm_number(c->'cost'); total:=qty*cost; perform private.crm_number(to_jsonb(total));
   paid:=private.crm_number(c->'paid'); if paid>total then raise exception 'OVERPAYMENT'; end if;
   stock:=(p->>'stock')::bigint; if stock+qty>1000000 then raise exception 'INVALID_QUANTITY'; end if;
   p:=jsonb_set(jsonb_set(p,'{cost}',to_jsonb(round((stock*(p->>'cost')::numeric+total)/(stock+qty))::bigint)),'{stock}',to_jsonb(stock+qty));
   if paid<total then
    if cid='' then raise exception 'CONTACT_REQUIRED'; end if;
    new_debt:=jsonb_build_object('id',op||'-debt','contactId',cid,'side','payable','total',total-paid,'paid',0,'due',private.crm_due(c->>'due'),'paused',false,'source','Закупка '||(p->>'name'));
   end if;
   m:=jsonb_build_object('kind','purchase','title','Приёмка · '||(p->>'name'),'cash',-paid,'category','Закупка','debtId',case when paid<total then op||'-debt' end,'lines',jsonb_build_array(jsonb_build_object('productId',p->>'id','name',p->>'name','qty',qty,'price',cost,'cost',cost,'unit',p->>'unit')));
  end if;
  s:=jsonb_set(s,array['products',pos::text],p);
 elsif kind='contact' then
  p:=c->'contact'; if coalesce(length(trim(p->>'name')),0) not between 1 and 120 or coalesce(p->>'phone','') !~ '^\+[1-9][0-9]{7,14}$' or coalesce(length(p->>'id'),0) not between 1 and 128 then raise exception 'INVALID_CONTACT'; end if;
  if exists(select 1 from jsonb_array_elements(s->'contacts') x where x->>'id'=p->>'id' or x->>'phone'=p->>'phone') then raise exception 'CONTACT_EXISTS'; end if;
  p:=jsonb_build_object('id',p->>'id','name',trim(p->>'name'),'phone',p->>'phone','note',left(coalesce(p->>'note',''),1000),'whatsappConsent',false);
  s:=jsonb_set(s,'{contacts}',(s->'contacts')||jsonb_build_array(p));
 elsif kind='contactConsent' then
  if not is_admin then raise exception 'ADMIN_REQUIRED'; end if;
  if jsonb_typeof(c->'consent') is distinct from 'boolean' then raise exception 'INVALID_COMMAND'; end if;
  select value,ordinality::int-1 into p,pos from jsonb_array_elements(s->'contacts') with ordinality x(value,ordinality) where value->>'id'=c->>'contactId';
  if p is null then raise exception 'CONTACT_NOT_FOUND'; end if;
  p:=p||jsonb_build_object('whatsappConsent',c->'consent','consentAt',stamp);
  s:=jsonb_set(s,array['contacts',pos::text],p);
 elsif kind='sale' then
  if jsonb_typeof(c->'lines') is distinct from 'array' or jsonb_array_length(c->'lines') not between 1 and 500 then raise exception 'INVALID_LINES'; end if;
  for l in select value from jsonb_array_elements(c->'lines') loop
   qty:=private.crm_number(l->'qty',1000000); if qty=0 then raise exception 'INVALID_QUANTITY'; end if;
  end loop;
  for l in select jsonb_build_object('productId',value->>'productId','qty',sum((value->>'qty')::bigint)) from jsonb_array_elements(c->'lines') group by value->>'productId' loop
   select value,ordinality::int-1 into p,pos from jsonb_array_elements(s->'products') with ordinality x(value,ordinality) where value->>'id'=l->>'productId';
   if p is null or coalesce((p->>'archived')::boolean,false) then raise exception 'PRODUCT_NOT_FOUND'; end if;
   qty:=private.crm_number(l->'qty',1000000); stock:=(p->>'stock')::bigint;
   if qty>stock then raise exception 'INSUFFICIENT_STOCK'; end if;
   price:=(p->>'price')::bigint; cost:=(p->>'cost')::bigint; gross:=gross+qty*price; cogs:=cogs+qty*cost;
   ls:=ls||jsonb_build_array(jsonb_build_object('productId',p->>'id','name',p->>'name','qty',qty,'price',price,'cost',cost,'unit',coalesce(p->>'unit','шт.')));
   s:=jsonb_set(s,array['products',pos::text,'stock'],to_jsonb(stock-qty));
  end loop;
  perform private.crm_number(to_jsonb(gross)); perform private.crm_number(to_jsonb(cogs));
  discount:=private.crm_number(coalesce(c->'discount','0')); rate:=private.crm_number(coalesce(c->'discountPercent','0'),10000);
  if c ? 'discountPercent' and round(gross::numeric*rate/10000)::bigint<>discount then raise exception 'INVALID_DISCOUNT_PERCENT'; end if;
  total:=gross-discount; if total<=0 then raise exception 'INVALID_DISCOUNT'; end if;
  paid:=private.crm_number(c->'paid'); if paid>total then raise exception 'OVERPAYMENT'; end if;
  if c ? 'expectedTotal' and private.crm_number(c->'expectedTotal')<>total then raise exception 'PRICE_CHANGED'; end if;
  customer:=trim(coalesce(nullif(c->>'customerName',''),(select x->>'name' from jsonb_array_elements(s->'contacts') x where x->>'id'=cid),''));
  if length(customer)>120 then raise exception 'INVALID_NAME'; end if;
  select 'ПР-'||lpad((count(*)+1)::text,6,'0') into doc from jsonb_array_elements(s->'movements') x where x->>'kind'='sale';
  if paid<total then new_debt:=jsonb_build_object('id',op||'-debt','contactId',cid,'side','receivable','total',total-paid,'paid',0,'due',private.crm_due(c->>'due'),'paused',false,'source',doc,'customerName',customer); end if;
  m:=jsonb_build_object('kind','sale','title','Продажа · '||doc,'cash',paid,'revenue',total,'cogs',cogs,'discount',discount,'discountPercent',case when c ? 'discountPercent' then rate end,'paymentMethod',coalesce(c->>'paymentMethod','cash'),'category','Продажи','lines',ls,'customerName',customer,'documentNumber',doc,'debtId',case when paid<total then op||'-debt' end);
 elsif kind='expense' then
  total:=private.crm_number(c->'amount'); if total=0 or coalesce(length(trim(c->>'category')),0)=0 then raise exception 'INVALID_EXPENSE'; end if;
  m:=jsonb_build_object('kind','expense','title',left(coalesce(nullif(trim(c->>'note'),''),c->>'category'),200),'cash',-total,'expense',total,'category',left(trim(c->>'category'),100));
 elsif kind='debt' then
  total:=private.crm_number(c->'amount'); if total=0 or cid='' or coalesce(c->>'side','') not in ('receivable','payable') then raise exception 'INVALID_DEBT'; end if;
  new_debt:=jsonb_build_object('id',op||'-debt','contactId',cid,'side',c->>'side','total',total,'paid',0,'due',private.crm_due(c->>'due'),'paused',false,'source','Начальный долг');
  m:=jsonb_build_object('kind','opening','title','Внесён начальный долг','debtId',op||'-debt');
 elsif kind in ('payment','pause') then
  select value,ordinality::int-1 into d,pos from jsonb_array_elements(s->'debts') with ordinality x(value,ordinality) where value->>'id'=c->>'debtId';
  if d is null then raise exception 'DEBT_NOT_FOUND'; end if;
  if kind='pause' then d:=jsonb_set(d,'{paused}',to_jsonb(not coalesce((d->>'paused')::boolean,false)));
  else
   paid:=private.crm_number(c->'amount'); if paid=0 or paid>(d->>'total')::bigint-(d->>'paid')::bigint then raise exception 'OVERPAYMENT'; end if;
   d:=jsonb_set(d,'{paid}',to_jsonb((d->>'paid')::bigint+paid));
   m:=jsonb_build_object('kind','payment','title',case when d->>'side'='receivable' then 'Погашение долга клиента' else 'Оплата нашего долга' end,'cash',case when d->>'side'='receivable' then paid else -paid end,'paymentMethod',coalesce(c->>'paymentMethod','cash'),'debtId',d->>'id');
  end if;
  s:=jsonb_set(s,array['debts',pos::text],d);
 else raise exception 'UNKNOWN_COMMAND'; end if;
 if m is not null then
  if m ? 'paymentMethod' and m->>'paymentMethod' not in ('cash','transfer') then raise exception 'INVALID_PAYMENT_METHOD'; end if;
  m:=jsonb_strip_nulls(jsonb_build_object('id',op,'at',stamp,'cash',0,'revenue',0,'cogs',0,'expense',0,'category','Прочее')||m);
  s:=jsonb_set(s,'{movements}',(s->'movements')||jsonb_build_array(m));
 end if;
 if new_debt is not null then s:=jsonb_set(s,'{debts}',(s->'debts')||jsonb_build_array(new_debt)); end if;
 return jsonb_set(s-'activity','{processed}',coalesce(s->'processed','[]')||to_jsonb(op));
end $$;

create or replace function public.initialize_store() returns jsonb language plpgsql security definer set search_path='' as $$
declare m public.memberships;
begin
 m:=private.store_member(); if m.role not in ('OWNER','MANAGER') then raise exception 'ADMIN_REQUIRED'; end if;
 perform 1 from public.organizations where id=m.org_id for update;
 m:=private.store_member(); if m.role not in ('OWNER','MANAGER') then raise exception 'ADMIN_REQUIRED'; end if;
 insert into public.store_crm_snapshots(org_id,payload,updated_by) values(m.org_id,jsonb_build_object('version',1,'name','Mobipart','products','[]'::jsonb,'contacts','[]'::jsonb,'debts','[]'::jsonb,'movements','[]'::jsonb,'processed','[]'::jsonb),auth.uid()) on conflict do nothing;
 return public.get_store_crm_context();
end $$;
revoke all on function public.initialize_store() from public,anon;
grant execute on function public.initialize_store() to authenticated;



-- 20260928160100_document_pagination_void.sql
-- Admin-only sale document annulment with stock restoration and an audit trail.
alter table private.store_crm_activity drop constraint if exists store_crm_activity_entity_type_check;
alter table private.store_crm_activity add constraint store_crm_activity_entity_type_check check (entity_type in ('product','debt','document'));
create or replace function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare kind text:=c->>'type'; p jsonb; d jsonb; m jsonb; l jsonb; ls jsonb:='[]';
 pos integer; product_pos integer; qty bigint; price bigint; cost bigint; stock bigint; gross bigint:=0; cogs bigint:=0;
 paid bigint; total bigint; discount bigint; rate bigint; cid text:=coalesce(c->>'contactId','');
 customer text; doc text; new_debt jsonb; tmp jsonb; code text;
begin
 if jsonb_typeof(c) is distinct from 'object' or op is null or length(op) not between 1 and 128 then raise exception 'INVALID_COMMAND'; end if;
 if kind in ('productUpdate','productArchive','productPhoto','purchase','saleVoid') and not is_admin then raise exception 'ADMIN_REQUIRED'; end if;
 if kind in ('sale','purchase','debt') and cid<>'' and not exists(select 1 from jsonb_array_elements(s->'contacts') x where x->>'id'=cid) then raise exception 'CONTACT_NOT_FOUND'; end if;
 if kind in ('product','productUpdate') then
  p:=c->'product'; code:=trim(coalesce(p->>'code',''));
  if coalesce(length(trim(p->>'name')),0) not between 1 and 200 or coalesce(length(p->>'id'),0) not between 1 and 128 or length(code)>512 then raise exception 'INVALID_PRODUCT'; end if;
  if exists(select 1 from jsonb_array_elements(s->'products') x where x->>'id'<>p->>'id' and code<>'' and x->>'code'=code) then raise exception 'DUPLICATE_CODE'; end if;
  price:=private.crm_number(p->'price'); cost:=case when is_admin then private.crm_number(p->'cost') else 0 end;
  stock:=private.crm_number(p->'stock',1000000); perform private.crm_number(p->'minimum',1000000);
  if length(coalesce(nullif(trim(p->>'unit'),''),'шт.'))>16 then raise exception 'INVALID_UNIT'; end if;
  p:=jsonb_build_object('id',p->>'id','name',trim(p->>'name'),'code',code,'category',left(coalesce(p->>'category','Прочее'),100),'price',price,'cost',cost,'stock',stock,'minimum',case when is_admin then (p->>'minimum')::bigint else 3 end,'unit',coalesce(nullif(trim(p->>'unit'),''),'шт.')) || case when p->>'photoUri' is not null then jsonb_build_object('photoUri',p->>'photoUri') else '{}'::jsonb end;
  select ordinality::int-1 into pos from jsonb_array_elements(s->'products') with ordinality x(value,ordinality) where value->>'id'=p->>'id';
  if kind='product' then
   if pos is not null then raise exception 'PRODUCT_EXISTS'; end if;
   s:=jsonb_set(s,'{products}',(s->'products')||jsonb_build_array(p));
  else
   if pos is null then raise exception 'PRODUCT_NOT_FOUND'; end if;
   if (c->'expectedProduct') is distinct from (s#>array['products',pos::text]) then raise exception 'PRODUCT_CHANGED'; end if;
   p:=p||jsonb_build_object('archived',coalesce(s#>array['products',pos::text,'archived'],'false'::jsonb));
   s:=jsonb_set(s,array['products',pos::text],p);
  end if;
 elsif kind in ('productArchive','productPhoto','purchase') then
  select value,ordinality::int-1 into p,pos from jsonb_array_elements(s->'products') with ordinality x(value,ordinality) where value->>'id'=c->>'productId';
  if p is null then raise exception 'PRODUCT_NOT_FOUND'; end if;
  if kind='productArchive' then
   if jsonb_typeof(c->'archived') is distinct from 'boolean' then raise exception 'INVALID_COMMAND'; end if;
   p:=jsonb_set(p,'{archived}',c->'archived');
  elsif kind='productPhoto' then
   p:=p-'photoUri'; if c->>'photoUri' is not null then p:=p||jsonb_build_object('photoUri',c->>'photoUri'); end if;
  else
   qty:=private.crm_number(c->'qty',1000000); if qty=0 then raise exception 'INVALID_QUANTITY'; end if;
   cost:=private.crm_number(c->'cost'); total:=qty*cost; perform private.crm_number(to_jsonb(total));
   paid:=private.crm_number(c->'paid'); if paid>total then raise exception 'OVERPAYMENT'; end if;
   stock:=(p->>'stock')::bigint; if stock+qty>1000000 then raise exception 'INVALID_QUANTITY'; end if;
   p:=jsonb_set(jsonb_set(p,'{cost}',to_jsonb(round((stock*(p->>'cost')::numeric+total)/(stock+qty))::bigint)),'{stock}',to_jsonb(stock+qty));
   if paid<total then
    if cid='' then raise exception 'CONTACT_REQUIRED'; end if;
    new_debt:=jsonb_build_object('id',op||'-debt','contactId',cid,'side','payable','total',total-paid,'paid',0,'due',private.crm_due(c->>'due'),'paused',false,'source','Закупка '||(p->>'name'));
   end if;
   m:=jsonb_build_object('kind','purchase','title','Приёмка · '||(p->>'name'),'cash',-paid,'category','Закупка','debtId',case when paid<total then op||'-debt' end,'lines',jsonb_build_array(jsonb_build_object('productId',p->>'id','name',p->>'name','qty',qty,'price',cost,'cost',cost,'unit',p->>'unit')));
  end if;
  s:=jsonb_set(s,array['products',pos::text],p);
 elsif kind='contact' then
  p:=c->'contact'; if coalesce(length(trim(p->>'name')),0) not between 1 and 120 or coalesce(p->>'phone','') !~ '^\+[1-9][0-9]{7,14}$' or coalesce(length(p->>'id'),0) not between 1 and 128 then raise exception 'INVALID_CONTACT'; end if;
  if exists(select 1 from jsonb_array_elements(s->'contacts') x where x->>'id'=p->>'id' or x->>'phone'=p->>'phone') then raise exception 'CONTACT_EXISTS'; end if;
  p:=jsonb_build_object('id',p->>'id','name',trim(p->>'name'),'phone',p->>'phone','note',left(coalesce(p->>'note',''),1000),'whatsappConsent',false);
  s:=jsonb_set(s,'{contacts}',(s->'contacts')||jsonb_build_array(p));
 elsif kind='contactConsent' then
  if not is_admin then raise exception 'ADMIN_REQUIRED'; end if;
  if jsonb_typeof(c->'consent') is distinct from 'boolean' then raise exception 'INVALID_COMMAND'; end if;
  select value,ordinality::int-1 into p,pos from jsonb_array_elements(s->'contacts') with ordinality x(value,ordinality) where value->>'id'=c->>'contactId';
  if p is null then raise exception 'CONTACT_NOT_FOUND'; end if;
  p:=p||jsonb_build_object('whatsappConsent',c->'consent','consentAt',stamp);
  s:=jsonb_set(s,array['contacts',pos::text],p);
 elsif kind='sale' then
  if jsonb_typeof(c->'lines') is distinct from 'array' or jsonb_array_length(c->'lines') not between 1 and 500 then raise exception 'INVALID_LINES'; end if;
  for l in select value from jsonb_array_elements(c->'lines') loop
   qty:=private.crm_number(l->'qty',1000000); if qty=0 then raise exception 'INVALID_QUANTITY'; end if;
  end loop;
  for l in select jsonb_build_object('productId',value->>'productId','qty',sum((value->>'qty')::bigint)) from jsonb_array_elements(c->'lines') group by value->>'productId' loop
   select value,ordinality::int-1 into p,pos from jsonb_array_elements(s->'products') with ordinality x(value,ordinality) where value->>'id'=l->>'productId';
   if p is null or coalesce((p->>'archived')::boolean,false) then raise exception 'PRODUCT_NOT_FOUND'; end if;
   qty:=private.crm_number(l->'qty',1000000); stock:=(p->>'stock')::bigint;
   if qty>stock then raise exception 'INSUFFICIENT_STOCK'; end if;
   price:=(p->>'price')::bigint; cost:=(p->>'cost')::bigint; gross:=gross+qty*price; cogs:=cogs+qty*cost;
   ls:=ls||jsonb_build_array(jsonb_build_object('productId',p->>'id','name',p->>'name','qty',qty,'price',price,'cost',cost,'unit',coalesce(p->>'unit','шт.')));
   s:=jsonb_set(s,array['products',pos::text,'stock'],to_jsonb(stock-qty));
  end loop;
  perform private.crm_number(to_jsonb(gross)); perform private.crm_number(to_jsonb(cogs));
  discount:=private.crm_number(coalesce(c->'discount','0')); rate:=private.crm_number(coalesce(c->'discountPercent','0'),10000);
  if c ? 'discountPercent' and round(gross::numeric*rate/10000)::bigint<>discount then raise exception 'INVALID_DISCOUNT_PERCENT'; end if;
  total:=gross-discount; if total<=0 then raise exception 'INVALID_DISCOUNT'; end if;
  paid:=private.crm_number(c->'paid'); if paid>total then raise exception 'OVERPAYMENT'; end if;
  if c ? 'expectedTotal' and private.crm_number(c->'expectedTotal')<>total then raise exception 'PRICE_CHANGED'; end if;
  customer:=trim(coalesce(nullif(c->>'customerName',''),(select x->>'name' from jsonb_array_elements(s->'contacts') x where x->>'id'=cid),''));
  if length(customer)>120 then raise exception 'INVALID_NAME'; end if;
  select 'ПР-'||lpad((count(*)+1)::text,6,'0') into doc from jsonb_array_elements(s->'movements') x where x->>'kind'='sale';
  if paid<total then new_debt:=jsonb_build_object('id',op||'-debt','contactId',cid,'side','receivable','total',total-paid,'paid',0,'due',private.crm_due(c->>'due'),'paused',false,'source',doc,'customerName',customer); end if;
  m:=jsonb_build_object('kind','sale','title','Продажа · '||doc,'cash',paid,'revenue',total,'cogs',cogs,'discount',discount,'discountPercent',case when c ? 'discountPercent' then rate end,'paymentMethod',coalesce(c->>'paymentMethod','cash'),'category','Продажи','lines',ls,'customerName',customer,'documentNumber',doc,'debtId',case when paid<total then op||'-debt' end);
 elsif kind='saleVoid' then
  if coalesce(length(c->>'saleId'),0) not between 1 and 128 then raise exception 'INVALID_COMMAND'; end if;
  select value,ordinality::int-1 into m,pos from jsonb_array_elements(s->'movements') with ordinality x(value,ordinality) where value->>'id'=c->>'saleId' and value->>'kind'='sale';
  if m is null then raise exception 'DOCUMENT_NOT_FOUND'; end if;
  if coalesce((m->>'voided')::boolean,false) then raise exception 'DOCUMENT_ALREADY_VOIDED'; end if;
  if m->>'debtId' is not null then
   select value into d from jsonb_array_elements(s->'debts') x(value) where value->>'id'=m->>'debtId';
   if d is null then raise exception 'DEBT_NOT_FOUND'; end if;
   if (d->>'paid')::bigint<>0 or exists(select 1 from jsonb_array_elements(s->'movements') x where x->>'kind'='payment' and x->>'debtId'=m->>'debtId') then raise exception 'DOCUMENT_HAS_PAYMENTS'; end if;
   s:=jsonb_set(s,'{debts}',coalesce((select jsonb_agg(value order by ordinality) from jsonb_array_elements(s->'debts') with ordinality x(value,ordinality) where value->>'id'<>m->>'debtId'),'[]'::jsonb));
  end if;
  for l in select value from jsonb_array_elements(coalesce(m->'lines','[]'::jsonb)) x(value) loop
   qty:=private.crm_number(l->'qty',1000000); if qty=0 then raise exception 'INVALID_QUANTITY'; end if;
   select value,ordinality::int-1 into p,product_pos from jsonb_array_elements(s->'products') with ordinality x(value,ordinality) where value->>'id'=l->>'productId';
   if p is null then raise exception 'PRODUCT_NOT_FOUND'; end if;
   stock:=(p->>'stock')::bigint; if stock+qty>1000000 then raise exception 'INVALID_QUANTITY'; end if;
   s:=jsonb_set(s,array['products',product_pos::text,'stock'],to_jsonb(stock+qty));
  end loop;
  m:=m||jsonb_build_object('voided',true,'voidedAt',stamp);
  s:=jsonb_set(s,array['movements',pos::text],m); m:=null;
 elsif kind='expense' then
  total:=private.crm_number(c->'amount'); if total=0 or coalesce(length(trim(c->>'category')),0)=0 then raise exception 'INVALID_EXPENSE'; end if;
  m:=jsonb_build_object('kind','expense','title',left(coalesce(nullif(trim(c->>'note'),''),c->>'category'),200),'cash',-total,'expense',total,'category',left(trim(c->>'category'),100));
 elsif kind='debt' then
  total:=private.crm_number(c->'amount'); if total=0 or cid='' or coalesce(c->>'side','') not in ('receivable','payable') then raise exception 'INVALID_DEBT'; end if;
  new_debt:=jsonb_build_object('id',op||'-debt','contactId',cid,'side',c->>'side','total',total,'paid',0,'due',private.crm_due(c->>'due'),'paused',false,'source','Начальный долг');
  m:=jsonb_build_object('kind','opening','title','Внесён начальный долг','debtId',op||'-debt');
 elsif kind in ('payment','pause') then
  select value,ordinality::int-1 into d,pos from jsonb_array_elements(s->'debts') with ordinality x(value,ordinality) where value->>'id'=c->>'debtId';
  if d is null then raise exception 'DEBT_NOT_FOUND'; end if;
  if kind='pause' then d:=jsonb_set(d,'{paused}',to_jsonb(not coalesce((d->>'paused')::boolean,false)));
  else
   paid:=private.crm_number(c->'amount'); if paid=0 or paid>(d->>'total')::bigint-(d->>'paid')::bigint then raise exception 'OVERPAYMENT'; end if;
   d:=jsonb_set(d,'{paid}',to_jsonb((d->>'paid')::bigint+paid));
   m:=jsonb_build_object('kind','payment','title',case when d->>'side'='receivable' then 'Погашение долга клиента' else 'Оплата нашего долга' end,'cash',case when d->>'side'='receivable' then paid else -paid end,'paymentMethod',coalesce(c->>'paymentMethod','cash'),'debtId',d->>'id');
  end if;
  s:=jsonb_set(s,array['debts',pos::text],d);
 else raise exception 'UNKNOWN_COMMAND'; end if;
 if m is not null then
  if m ? 'paymentMethod' and m->>'paymentMethod' not in ('cash','transfer') then raise exception 'INVALID_PAYMENT_METHOD'; end if;
  m:=jsonb_strip_nulls(jsonb_build_object('id',op,'at',stamp,'cash',0,'revenue',0,'cogs',0,'expense',0,'category','Прочее')||m);
  s:=jsonb_set(s,'{movements}',(s->'movements')||jsonb_build_array(m));
 end if;
 if new_debt is not null then s:=jsonb_set(s,'{debts}',(s->'debts')||jsonb_build_array(new_debt)); end if;
 return jsonb_set(s-'activity','{processed}',coalesce(s->'processed','[]')||to_jsonb(op));
end $$;

create or replace function public.execute_store_command(p_command jsonb,p_id text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare member public.memberships; snap public.store_crm_snapshots; prior jsonb; result jsonb; p jsonb;
begin
 member:=private.store_member();
 perform 1 from public.organizations where id=member.org_id for update;
 member:=private.store_member(); -- Recheck after lock: concurrent access revocations take effect.
 select * into snap from public.store_crm_snapshots where org_id=member.org_id for update;
 if snap.org_id is null then raise exception 'STORE_NOT_INITIALIZED'; end if;
 select command into prior from private.store_commands where org_id=member.org_id and id=p_id;
 if prior is not null then
  if prior is distinct from p_command then raise exception 'OPERATION_ID_CONFLICT'; end if;
  return public.get_store_crm_context();
 end if;
 if snap.payload->'processed' ? p_id then raise exception 'OPERATION_ID_CONFLICT'; end if;
 -- Photo references must refer to an uploaded file within this store.
 p:=case when p_command->>'type' in ('product','productUpdate') then p_command->'product' else p_command end;
 if p->>'photoUri' is not null and (p->>'photoUri' not like 'storage://' || member.org_id::text || '/%' or not exists(select 1 from storage.objects where bucket_id='product-photos' and name=substring(p->>'photoUri' from 11))) then raise exception 'INVALID_PHOTO'; end if;
 result:=private.apply_store_command(snap.payload,p_command,p_id,clock_timestamp(),member.role in ('OWNER','MANAGER'));
 if not exists(select 1 from private.store_backups where org_id=member.org_id and at>now()-interval '1 hour') then
  insert into private.store_backups(org_id,payload,reason) values(member.org_id,snap.payload,'automatic');
 end if;
 insert into private.store_commands(org_id,id,actor_id,command) values(member.org_id,p_id,auth.uid(),p_command);
 update public.store_crm_snapshots set payload=result,updated_at=clock_timestamp(),updated_by=auth.uid() where org_id=member.org_id;
 if p_command->>'type'='saleVoid' then
  insert into private.store_crm_activity(org_id,at,actor_id,actor_label,entity_type,entity_id,entity_name,action,changes)
  select member.org_id,clock_timestamp(),auth.uid(),coalesce(u.raw_user_meta_data->>'name',u.email,auth.uid()::text),'document',p_command->>'saleId',coalesce(q.x->>'documentNumber','Документ'),'Аннулирован документ',jsonb_build_object('Статус',jsonb_build_object('before','Действует','after','Аннулирован'))
  from auth.users u cross join lateral (select value as x from jsonb_array_elements(result->'movements') where value->>'id'=p_command->>'saleId' limit 1) q where u.id=auth.uid();
 end if;
 return public.get_store_crm_context();
end $$;
revoke all on function public.execute_store_command(jsonb,text) from public,anon;
grant execute on function public.execute_store_command(jsonb,text) to authenticated;


-- 20260928200000_debt_trash_due_time.sql
-- Extend command processing without changing the immutable financial-ledger rules.
-- A debt may be entered with a free-text name instead of a pre-created contact.
-- Archived products remain as tombstones for historic documents, but the UI's trash
-- allows restoration for 30 days only.
create or replace function public.execute_store_command(p_command jsonb,p_id text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 member public.memberships;
 snap public.store_crm_snapshots;
 prior jsonb;
 result jsonb;
 p jsonb;
 working jsonb;
 c jsonb:=p_command;
 kind text:=p_command->>'type';
 temp_contact_id text;
 item jsonb;
 items jsonb;
 stamp timestamptz:=clock_timestamp();
begin
 member:=private.store_member();
 perform 1 from public.organizations where id=member.org_id for update;
 member:=private.store_member();
 select * into snap from public.store_crm_snapshots where org_id=member.org_id for update;
 if snap.org_id is null then raise exception 'STORE_NOT_INITIALIZED'; end if;
 working:=snap.payload;
 select command into prior from private.store_commands where org_id=member.org_id and id=p_id;
 if prior is not null then
  if prior is distinct from p_command then raise exception 'OPERATION_ID_CONFLICT'; end if;
  return public.get_store_crm_context();
 end if;
 if snap.payload->'processed' ? p_id then raise exception 'OPERATION_ID_CONFLICT'; end if;

 -- Keep restore available for thirty days, then expire it while retaining the
 -- hidden product tombstone so old receipts and stock reversals stay referentially safe.
 if kind='productArchive' and coalesce((p_command->>'archived')::boolean,false)=false then
  select value into p from jsonb_array_elements(snap.payload->'products') where value->>'id'=p_command->>'productId';
  if p->>'archivedAt' is not null and (p->>'archivedAt')::timestamptz<=stamp-interval '30 days' then
   raise exception 'TRASH_EXPIRED';
  end if;
 end if;

 -- Execute the existing debt validation path with a temporary in-memory contact,
 -- then remove that contact before committing. No fake contact is stored in the shop.
 if kind='debt' and coalesce(nullif(trim(c->>'contactId'),''),'')='' then
  temp_contact_id:='debt-temp-'||md5(p_id);
  p:=jsonb_build_object('id',temp_contact_id,'name',coalesce(nullif(trim(c->>'customerName'),''),'Без имени'),'phone','','note','','whatsappConsent',false);
  c:=jsonb_set(c,'{contactId}',to_jsonb(temp_contact_id),true);
  working:=jsonb_set(working,'{contacts}',coalesce(working->'contacts','[]'::jsonb)||jsonb_build_array(p),true);
 end if;

 -- Photo references must refer to an uploaded file within this store.
 p:=case when c->>'type' in ('product','productUpdate') then c->'product' else c end;
 if p->>'photoUri' is not null and (p->>'photoUri' not like 'storage://'||member.org_id::text||'/%' or not exists(select 1 from storage.objects where bucket_id='product-photos' and name=substring(p->>'photoUri' from 11))) then raise exception 'INVALID_PHOTO'; end if;
 result:=private.apply_store_command(working,c,p_id,stamp,member.role in ('OWNER','MANAGER'));

 if temp_contact_id is not null then
  select coalesce(jsonb_agg(value order by ordinality),'[]'::jsonb) into items
  from jsonb_array_elements(result->'contacts') with ordinality x(value,ordinality)
  where value->>'id'<>temp_contact_id;
  result:=jsonb_set(result,'{contacts}',items,true);
  select coalesce(jsonb_agg(case when value->>'id'=p_id||'-debt' then
    jsonb_set(jsonb_set(value,'{contactId}','""'::jsonb,true),'{customerName}',to_jsonb(coalesce(nullif(trim(p_command->>'customerName'),''),'Без имени')),true)
   else value end order by ordinality),'[]'::jsonb) into items
  from jsonb_array_elements(result->'debts') with ordinality x(value,ordinality);
  result:=jsonb_set(result,'{debts}',items,true);
 end if;

 if p_command->>'dueTime' is not null then
  if p_command->>'dueTime' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'INVALID_DUE_TIME'; end if;
  select coalesce(jsonb_agg(case when value->>'id'=p_id||'-debt' then value||jsonb_build_object('dueTime',p_command->>'dueTime') else value end order by ordinality),'[]'::jsonb) into items
  from jsonb_array_elements(result->'debts') with ordinality x(value,ordinality);
  result:=jsonb_set(result,'{debts}',items,true);
 end if;

 if kind='productArchive' then
  select coalesce(jsonb_agg(case when value->>'id'=p_command->>'productId' then
    case when coalesce((p_command->>'archived')::boolean,false) then jsonb_set(value,'{archivedAt}',to_jsonb(stamp),true) else value-'archivedAt' end
   else value end order by ordinality),'[]'::jsonb) into items
  from jsonb_array_elements(result->'products') with ordinality x(value,ordinality);
  result:=jsonb_set(result,'{products}',items,true);
 end if;

 if not exists(select 1 from private.store_backups where org_id=member.org_id and at>now()-interval '1 hour') then
  insert into private.store_backups(org_id,payload,reason) values(member.org_id,snap.payload,'automatic');
 end if;
 insert into private.store_commands(org_id,id,actor_id,command) values(member.org_id,p_id,auth.uid(),p_command);
 update public.store_crm_snapshots set payload=result,updated_at=stamp,updated_by=auth.uid() where org_id=member.org_id;
 return public.get_store_crm_context();
end $$;
revoke all on function public.execute_store_command(jsonb,text) from public,anon;
grant execute on function public.execute_store_command(jsonb,text) to authenticated;


-- 20260929221837_conditional_store_sync.sql
-- Small authenticated version check. Existing clients keep using get_store_crm_context().
create or replace function public.get_store_crm_if_changed(
 p_org_id uuid default null,
 p_updated_at timestamptz default null,
 p_role text default null,
 p_activity_id bigint default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
 member public.memberships;
 revision timestamptz;
 access_role text;
 activity_id bigint;
begin
 member := private.store_member();
 access_role := case when member.role in ('OWNER','MANAGER') then 'admin' else 'user' end;
 select updated_at into revision from public.store_crm_snapshots where org_id=member.org_id;
 select coalesce(max(id),0) into activity_id from private.store_crm_activity where org_id=member.org_id;
 if p_org_id=member.org_id and p_role=access_role and p_updated_at is not distinct from revision and p_activity_id=activity_id then
  return jsonb_build_object('unchanged',true,'orgId',member.org_id,'role',access_role,'updatedAt',revision,'activityId',activity_id);
 end if;
 return public.get_store_crm_context();
end;
$$;
revoke all on function public.get_store_crm_if_changed(uuid,timestamptz,text,bigint) from public,anon;
grant execute on function public.get_store_crm_if_changed(uuid,timestamptz,text,bigint) to authenticated;


-- 20261001132005_shared_product_codes.sql
-- Allow separate products to share a QR or barcode.
create or replace function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare kind text:=c->>'type'; p jsonb; d jsonb; m jsonb; l jsonb; ls jsonb:='[]';
 pos integer; product_pos integer; qty bigint; price bigint; cost bigint; stock bigint; gross bigint:=0; cogs bigint:=0;
 paid bigint; total bigint; discount bigint; rate bigint; cid text:=coalesce(c->>'contactId','');
 customer text; doc text; new_debt jsonb; tmp jsonb; code text;
begin
 if jsonb_typeof(c) is distinct from 'object' or op is null or length(op) not between 1 and 128 then raise exception 'INVALID_COMMAND'; end if;
 if kind in ('productUpdate','productArchive','productPhoto','purchase','saleVoid') and not is_admin then raise exception 'ADMIN_REQUIRED'; end if;
 if kind in ('sale','purchase','debt') and cid<>'' and not exists(select 1 from jsonb_array_elements(s->'contacts') x where x->>'id'=cid) then raise exception 'CONTACT_NOT_FOUND'; end if;
 if kind in ('product','productUpdate') then
  p:=c->'product'; code:=trim(coalesce(p->>'code',''));
  if coalesce(length(trim(p->>'name')),0) not between 1 and 200 or coalesce(length(p->>'id'),0) not between 1 and 128 or length(code)>512 then raise exception 'INVALID_PRODUCT'; end if;
  price:=private.crm_number(p->'price'); cost:=case when is_admin then private.crm_number(p->'cost') else 0 end;
  stock:=private.crm_number(p->'stock',1000000); perform private.crm_number(p->'minimum',1000000);
  if length(coalesce(nullif(trim(p->>'unit'),''),'шт.'))>16 then raise exception 'INVALID_UNIT'; end if;
  p:=jsonb_build_object('id',p->>'id','name',trim(p->>'name'),'code',code,'category',left(coalesce(p->>'category','Прочее'),100),'price',price,'cost',cost,'stock',stock,'minimum',case when is_admin then (p->>'minimum')::bigint else 3 end,'unit',coalesce(nullif(trim(p->>'unit'),''),'шт.')) || case when p->>'photoUri' is not null then jsonb_build_object('photoUri',p->>'photoUri') else '{}'::jsonb end;
  select ordinality::int-1 into pos from jsonb_array_elements(s->'products') with ordinality x(value,ordinality) where value->>'id'=p->>'id';
  if kind='product' then
   if pos is not null then raise exception 'PRODUCT_EXISTS'; end if;
   s:=jsonb_set(s,'{products}',(s->'products')||jsonb_build_array(p));
  else
   if pos is null then raise exception 'PRODUCT_NOT_FOUND'; end if;
   if (c->'expectedProduct') is distinct from (s#>array['products',pos::text]) then raise exception 'PRODUCT_CHANGED'; end if;
   p:=p||jsonb_build_object('archived',coalesce(s#>array['products',pos::text,'archived'],'false'::jsonb));
   s:=jsonb_set(s,array['products',pos::text],p);
  end if;
 elsif kind in ('productArchive','productPhoto','purchase') then
  select value,ordinality::int-1 into p,pos from jsonb_array_elements(s->'products') with ordinality x(value,ordinality) where value->>'id'=c->>'productId';
  if p is null then raise exception 'PRODUCT_NOT_FOUND'; end if;
  if kind='productArchive' then
   if jsonb_typeof(c->'archived') is distinct from 'boolean' then raise exception 'INVALID_COMMAND'; end if;
   p:=jsonb_set(p,'{archived}',c->'archived');
  elsif kind='productPhoto' then
   p:=p-'photoUri'; if c->>'photoUri' is not null then p:=p||jsonb_build_object('photoUri',c->>'photoUri'); end if;
  else
   qty:=private.crm_number(c->'qty',1000000); if qty=0 then raise exception 'INVALID_QUANTITY'; end if;
   cost:=private.crm_number(c->'cost'); total:=qty*cost; perform private.crm_number(to_jsonb(total));
   paid:=private.crm_number(c->'paid'); if paid>total then raise exception 'OVERPAYMENT'; end if;
   stock:=(p->>'stock')::bigint; if stock+qty>1000000 then raise exception 'INVALID_QUANTITY'; end if;
   p:=jsonb_set(jsonb_set(p,'{cost}',to_jsonb(round((stock*(p->>'cost')::numeric+total)/(stock+qty))::bigint)),'{stock}',to_jsonb(stock+qty));
   if paid<total then
    if cid='' then raise exception 'CONTACT_REQUIRED'; end if;
    new_debt:=jsonb_build_object('id',op||'-debt','contactId',cid,'side','payable','total',total-paid,'paid',0,'due',private.crm_due(c->>'due'),'paused',false,'source','Закупка '||(p->>'name'));
   end if;
   m:=jsonb_build_object('kind','purchase','title','Приёмка · '||(p->>'name'),'cash',-paid,'category','Закупка','debtId',case when paid<total then op||'-debt' end,'lines',jsonb_build_array(jsonb_build_object('productId',p->>'id','name',p->>'name','qty',qty,'price',cost,'cost',cost,'unit',p->>'unit')));
  end if;
  s:=jsonb_set(s,array['products',pos::text],p);
 elsif kind='contact' then
  p:=c->'contact'; if coalesce(length(trim(p->>'name')),0) not between 1 and 120 or coalesce(p->>'phone','') !~ '^\+[1-9][0-9]{7,14}$' or coalesce(length(p->>'id'),0) not between 1 and 128 then raise exception 'INVALID_CONTACT'; end if;
  if exists(select 1 from jsonb_array_elements(s->'contacts') x where x->>'id'=p->>'id' or x->>'phone'=p->>'phone') then raise exception 'CONTACT_EXISTS'; end if;
  p:=jsonb_build_object('id',p->>'id','name',trim(p->>'name'),'phone',p->>'phone','note',left(coalesce(p->>'note',''),1000),'whatsappConsent',false);
  s:=jsonb_set(s,'{contacts}',(s->'contacts')||jsonb_build_array(p));
 elsif kind='contactConsent' then
  if not is_admin then raise exception 'ADMIN_REQUIRED'; end if;
  if jsonb_typeof(c->'consent') is distinct from 'boolean' then raise exception 'INVALID_COMMAND'; end if;
  select value,ordinality::int-1 into p,pos from jsonb_array_elements(s->'contacts') with ordinality x(value,ordinality) where value->>'id'=c->>'contactId';
  if p is null then raise exception 'CONTACT_NOT_FOUND'; end if;
  p:=p||jsonb_build_object('whatsappConsent',c->'consent','consentAt',stamp);
  s:=jsonb_set(s,array['contacts',pos::text],p);
 elsif kind='sale' then
  if jsonb_typeof(c->'lines') is distinct from 'array' or jsonb_array_length(c->'lines') not between 1 and 500 then raise exception 'INVALID_LINES'; end if;
  for l in select value from jsonb_array_elements(c->'lines') loop
   qty:=private.crm_number(l->'qty',1000000); if qty=0 then raise exception 'INVALID_QUANTITY'; end if;
  end loop;
  for l in select jsonb_build_object('productId',value->>'productId','qty',sum((value->>'qty')::bigint)) from jsonb_array_elements(c->'lines') group by value->>'productId' loop
   select value,ordinality::int-1 into p,pos from jsonb_array_elements(s->'products') with ordinality x(value,ordinality) where value->>'id'=l->>'productId';
   if p is null or coalesce((p->>'archived')::boolean,false) then raise exception 'PRODUCT_NOT_FOUND'; end if;
   qty:=private.crm_number(l->'qty',1000000); stock:=(p->>'stock')::bigint;
   if qty>stock then raise exception 'INSUFFICIENT_STOCK'; end if;
   price:=(p->>'price')::bigint; cost:=(p->>'cost')::bigint; gross:=gross+qty*price; cogs:=cogs+qty*cost;
   ls:=ls||jsonb_build_array(jsonb_build_object('productId',p->>'id','name',p->>'name','qty',qty,'price',price,'cost',cost,'unit',coalesce(p->>'unit','шт.')));
   s:=jsonb_set(s,array['products',pos::text,'stock'],to_jsonb(stock-qty));
  end loop;
  perform private.crm_number(to_jsonb(gross)); perform private.crm_number(to_jsonb(cogs));
  discount:=private.crm_number(coalesce(c->'discount','0')); rate:=private.crm_number(coalesce(c->'discountPercent','0'),10000);
  if c ? 'discountPercent' and round(gross::numeric*rate/10000)::bigint<>discount then raise exception 'INVALID_DISCOUNT_PERCENT'; end if;
  total:=gross-discount; if total<=0 then raise exception 'INVALID_DISCOUNT'; end if;
  paid:=private.crm_number(c->'paid'); if paid>total then raise exception 'OVERPAYMENT'; end if;
  if c ? 'expectedTotal' and private.crm_number(c->'expectedTotal')<>total then raise exception 'PRICE_CHANGED'; end if;
  customer:=trim(coalesce(nullif(c->>'customerName',''),(select x->>'name' from jsonb_array_elements(s->'contacts') x where x->>'id'=cid),''));
  if length(customer)>120 then raise exception 'INVALID_NAME'; end if;
  select 'ПР-'||lpad((count(*)+1)::text,6,'0') into doc from jsonb_array_elements(s->'movements') x where x->>'kind'='sale';
  if paid<total then new_debt:=jsonb_build_object('id',op||'-debt','contactId',cid,'side','receivable','total',total-paid,'paid',0,'due',private.crm_due(c->>'due'),'paused',false,'source',doc,'customerName',customer); end if;
  m:=jsonb_build_object('kind','sale','title','Продажа · '||doc,'cash',paid,'revenue',total,'cogs',cogs,'discount',discount,'discountPercent',case when c ? 'discountPercent' then rate end,'paymentMethod',coalesce(c->>'paymentMethod','cash'),'category','Продажи','lines',ls,'customerName',customer,'documentNumber',doc,'debtId',case when paid<total then op||'-debt' end);
 elsif kind='saleVoid' then
  if coalesce(length(c->>'saleId'),0) not between 1 and 128 then raise exception 'INVALID_COMMAND'; end if;
  select value,ordinality::int-1 into m,pos from jsonb_array_elements(s->'movements') with ordinality x(value,ordinality) where value->>'id'=c->>'saleId' and value->>'kind'='sale';
  if m is null then raise exception 'DOCUMENT_NOT_FOUND'; end if;
  if coalesce((m->>'voided')::boolean,false) then raise exception 'DOCUMENT_ALREADY_VOIDED'; end if;
  if m->>'debtId' is not null then
   select value into d from jsonb_array_elements(s->'debts') x(value) where value->>'id'=m->>'debtId';
   if d is null then raise exception 'DEBT_NOT_FOUND'; end if;
   if (d->>'paid')::bigint<>0 or exists(select 1 from jsonb_array_elements(s->'movements') x where x->>'kind'='payment' and x->>'debtId'=m->>'debtId') then raise exception 'DOCUMENT_HAS_PAYMENTS'; end if;
   s:=jsonb_set(s,'{debts}',coalesce((select jsonb_agg(value order by ordinality) from jsonb_array_elements(s->'debts') with ordinality x(value,ordinality) where value->>'id'<>m->>'debtId'),'[]'::jsonb));
  end if;
  for l in select value from jsonb_array_elements(coalesce(m->'lines','[]'::jsonb)) x(value) loop
   qty:=private.crm_number(l->'qty',1000000); if qty=0 then raise exception 'INVALID_QUANTITY'; end if;
   select value,ordinality::int-1 into p,product_pos from jsonb_array_elements(s->'products') with ordinality x(value,ordinality) where value->>'id'=l->>'productId';
   if p is null then raise exception 'PRODUCT_NOT_FOUND'; end if;
   stock:=(p->>'stock')::bigint; if stock+qty>1000000 then raise exception 'INVALID_QUANTITY'; end if;
   s:=jsonb_set(s,array['products',product_pos::text,'stock'],to_jsonb(stock+qty));
  end loop;
  m:=m||jsonb_build_object('voided',true,'voidedAt',stamp);
  s:=jsonb_set(s,array['movements',pos::text],m); m:=null;
 elsif kind='expense' then
  total:=private.crm_number(c->'amount'); if total=0 or coalesce(length(trim(c->>'category')),0)=0 then raise exception 'INVALID_EXPENSE'; end if;
  m:=jsonb_build_object('kind','expense','title',left(coalesce(nullif(trim(c->>'note'),''),c->>'category'),200),'cash',-total,'expense',total,'category',left(trim(c->>'category'),100));
 elsif kind='debt' then
  total:=private.crm_number(c->'amount'); if total=0 or cid='' or coalesce(c->>'side','') not in ('receivable','payable') then raise exception 'INVALID_DEBT'; end if;
  new_debt:=jsonb_build_object('id',op||'-debt','contactId',cid,'side',c->>'side','total',total,'paid',0,'due',private.crm_due(c->>'due'),'paused',false,'source','Начальный долг');
  m:=jsonb_build_object('kind','opening','title','Внесён начальный долг','debtId',op||'-debt');
 elsif kind in ('payment','pause') then
  select value,ordinality::int-1 into d,pos from jsonb_array_elements(s->'debts') with ordinality x(value,ordinality) where value->>'id'=c->>'debtId';
  if d is null then raise exception 'DEBT_NOT_FOUND'; end if;
  if kind='pause' then d:=jsonb_set(d,'{paused}',to_jsonb(not coalesce((d->>'paused')::boolean,false)));
  else
   paid:=private.crm_number(c->'amount'); if paid=0 or paid>(d->>'total')::bigint-(d->>'paid')::bigint then raise exception 'OVERPAYMENT'; end if;
   d:=jsonb_set(d,'{paid}',to_jsonb((d->>'paid')::bigint+paid));
   m:=jsonb_build_object('kind','payment','title',case when d->>'side'='receivable' then 'Погашение долга клиента' else 'Оплата нашего долга' end,'cash',case when d->>'side'='receivable' then paid else -paid end,'paymentMethod',coalesce(c->>'paymentMethod','cash'),'debtId',d->>'id');
  end if;
  s:=jsonb_set(s,array['debts',pos::text],d);
 else raise exception 'UNKNOWN_COMMAND'; end if;
 if m is not null then
  if m ? 'paymentMethod' and m->>'paymentMethod' not in ('cash','transfer') then raise exception 'INVALID_PAYMENT_METHOD'; end if;
  m:=jsonb_strip_nulls(jsonb_build_object('id',op,'at',stamp,'cash',0,'revenue',0,'cogs',0,'expense',0,'category','Прочее')||m);
  s:=jsonb_set(s,'{movements}',(s->'movements')||jsonb_build_array(m));
 end if;
 if new_debt is not null then s:=jsonb_set(s,'{debts}',(s->'debts')||jsonb_build_array(new_debt)); end if;
 return jsonb_set(s-'activity','{processed}',coalesce(s->'processed','[]')||to_jsonb(op));
end $$;



-- 20261003180600_debt_operation_management.sql
-- Keep all writes inside execute_store_command's organization lock, role check,
-- command log and idempotency boundary. Cancelled records remain in history.
alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean) rename to apply_store_command_before_debt_management;
create or replace function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare
 kind text:=c->>'type'; d jsonb; m jsonb; origin jsonb; replacement jsonb; old_movements jsonb:=s->'movements';
 dp integer; mp integer; origin_pos integer; total bigint; paid bigint; amount bigint; base_paid bigint;
 cid text:=coalesce(c->>'contactId',''); customer text; result jsonb; working jsonb; original_processed jsonb:=s->'processed';
begin
 if jsonb_typeof(c) is distinct from 'object' or op is null or length(op) not between 1 and 128 then raise exception 'INVALID_COMMAND'; end if;
 if kind in ('debtUpdate','debtVoid','paymentUpdate','paymentVoid','saleUpdate') then
  if not is_admin then raise exception 'ADMIN_REQUIRED'; end if;
  if kind in ('debtUpdate','debtVoid') then
   select value,ordinality::int-1 into d,dp from jsonb_array_elements(s->'debts') with ordinality x(value,ordinality) where value->>'id'=c->>'debtId';
   if d is null then raise exception 'DEBT_NOT_FOUND'; end if;
   if d is distinct from c->'expectedDebt' then raise exception 'STALE_STATE'; end if;
   select value,ordinality::int-1 into origin,origin_pos from jsonb_array_elements(s->'movements') with ordinality x(value,ordinality)
    where value->>'debtId'=d->>'id' and value->>'kind' in ('opening','sale','purchase') and not coalesce((value->>'voided')::boolean,false);
   if origin is null then raise exception 'DEBT_NOT_FOUND'; end if;
   if kind='debtVoid' then
    if origin->>'kind'<>'opening' then raise exception 'USE_DOCUMENT'; end if;
    if (d->>'paid')::bigint<>0 or exists(select 1 from jsonb_array_elements(s->'movements') x where x->>'kind'='payment' and x->>'debtId'=d->>'id' and not coalesce((x->>'voided')::boolean,false)) then raise exception 'DOCUMENT_HAS_PAYMENTS'; end if;
    origin:=origin||jsonb_strip_nulls(jsonb_build_object('voided',true,'voidedAt',stamp,'contactId',d->>'contactId','customerName',d->>'customerName','side',d->>'side','amount',d->'total'));
    s:=jsonb_set(s,array['movements',origin_pos::text],origin);
    s:=jsonb_set(s,'{debts}',coalesce((select jsonb_agg(value order by ordinality) from jsonb_array_elements(s->'debts') with ordinality x(value,ordinality) where value->>'id'<>d->>'id'),'[]'::jsonb));
   else
    total:=private.crm_number(c->'amount');
    if total=0 or total<(d->>'paid')::bigint then raise exception 'OVERPAYMENT'; end if;
    if origin->>'kind'<>'opening' and total<>(d->>'total')::bigint then raise exception 'USE_DOCUMENT'; end if;
    if cid<>'' and not exists(select 1 from jsonb_array_elements(s->'contacts') x where x->>'id'=cid) then raise exception 'CONTACT_NOT_FOUND'; end if;
    customer:=trim(coalesce(nullif(c->>'customerName',''),(select x->>'name' from jsonb_array_elements(s->'contacts') x where x->>'id'=cid),''));
    if length(customer)>120 or (cid='' and customer='') then raise exception 'CONTACT_REQUIRED'; end if;
    if c->>'dueTime' is not null and c->>'dueTime' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'INVALID_DUE_TIME'; end if;
    d:=jsonb_strip_nulls((d-'dueTime')||jsonb_build_object('total',total,'contactId',cid,'customerName',customer,'due',private.crm_due(c->>'due'),'dueTime',c->>'dueTime'));
    s:=jsonb_set(s,array['debts',dp::text],d);
    s:=jsonb_set(s,'{movements}',(select jsonb_agg(case when value->>'debtId'=d->>'id' then value||jsonb_build_object('contactId',cid,'customerName',customer,'side',d->>'side')||case when value->>'kind'='opening' then jsonb_build_object('amount',total) else '{}'::jsonb end else value end order by ordinality) from jsonb_array_elements(s->'movements') with ordinality x(value,ordinality)));
   end if;
  elsif kind in ('paymentUpdate','paymentVoid') then
   select value,ordinality::int-1 into m,mp from jsonb_array_elements(s->'movements') with ordinality x(value,ordinality) where value->>'id'=c->>'paymentId' and value->>'kind'='payment';
   if m is null or coalesce((m->>'voided')::boolean,false) then raise exception 'PAYMENT_NOT_FOUND'; end if;
   if m is distinct from c->'expectedMovement' then raise exception 'STALE_STATE'; end if;
   select value,ordinality::int-1 into d,dp from jsonb_array_elements(s->'debts') with ordinality x(value,ordinality) where value->>'id'=m->>'debtId';
   if d is null then raise exception 'DEBT_NOT_FOUND'; end if;
   base_paid:=(d->>'paid')::bigint-abs((m->>'cash')::bigint);
   if base_paid<0 then raise exception 'INVALID_PAYMENT'; end if;
   if kind='paymentVoid' then
    paid:=base_paid;m:=m||jsonb_build_object('voided',true,'voidedAt',stamp);
   else
    amount:=private.crm_number(c->'amount');paid:=base_paid+amount;
    if amount=0 or paid>(d->>'total')::bigint then raise exception 'OVERPAYMENT'; end if;
    if coalesce(c->>'paymentMethod','') not in ('cash','transfer') then raise exception 'INVALID_PAYMENT_METHOD'; end if;
    m:=m||jsonb_build_object('cash',case when d->>'side'='receivable' then amount else -amount end,'paymentMethod',c->>'paymentMethod');
   end if;
   s:=jsonb_set(s,array['debts',dp::text,'paid'],to_jsonb(paid));s:=jsonb_set(s,array['movements',mp::text],m);
  else
   select value,ordinality::int-1 into m,mp from jsonb_array_elements(s->'movements') with ordinality x(value,ordinality) where value->>'id'=c->>'saleId' and value->>'kind'='sale';
   if m is null or coalesce((m->>'voided')::boolean,false) then raise exception 'DOCUMENT_NOT_FOUND'; end if;
   if m is distinct from c->'expectedMovement' then raise exception 'STALE_STATE'; end if;
   if c#>>'{sale,type}' is distinct from 'sale' then raise exception 'INVALID_COMMAND'; end if;
   working:=private.apply_store_command(s,jsonb_build_object('type','saleVoid','saleId',m->>'id'),op,stamp,true);
   working:=jsonb_set(working,'{movements}',coalesce((select jsonb_agg(value order by ordinality) from jsonb_array_elements(working->'movements') with ordinality x(value,ordinality) where value->>'id'<>m->>'id'),'[]'::jsonb));
   working:=private.apply_store_command(working,c->'sale',m->>'id',(m->>'at')::timestamptz,true);
   select value into replacement from jsonb_array_elements(working->'movements') where value->>'id'=m->>'id';
   replacement:=replacement||jsonb_build_object('documentNumber',m->>'documentNumber','title',m->>'title');
   working:=jsonb_set(working,'{movements}',(select jsonb_agg(case when value->>'id'=m->>'id' then replacement else value end order by ordinality) from jsonb_array_elements(old_movements) with ordinality x(value,ordinality)));
   working:=jsonb_set(working,'{debts}',coalesce((select jsonb_agg(case when value->>'id'=replacement->>'debtId' then value||jsonb_strip_nulls(jsonb_build_object('source',m->>'documentNumber','dueTime',c#>>'{sale,dueTime}')) else value end order by ordinality) from jsonb_array_elements(working->'debts') with ordinality x(value,ordinality)),'[]'::jsonb));
   if c#>>'{sale,dueTime}' is not null and c#>>'{sale,dueTime}' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'INVALID_DUE_TIME'; end if;
   s:=working;
  end if;
  return jsonb_set(s-'activity','{processed}',coalesce(original_processed,'[]'::jsonb)||to_jsonb(op));
 end if;
 -- The older saleVoid rejects even cancelled payments. Hide those during
 -- validation, then retain their tombstones in the result in the original order.
 working:=s;
 if kind='saleVoid' then
  working:=jsonb_set(working,'{movements}',coalesce((select jsonb_agg(value order by ordinality) from jsonb_array_elements(s->'movements') with ordinality x(value,ordinality) where not(value->>'kind'='payment' and coalesce((value->>'voided')::boolean,false))),'[]'::jsonb));
 end if;
 result:=private.apply_store_command_before_debt_management(working,c,op,stamp,is_admin);
 if kind='saleVoid' then
  result:=jsonb_set(result,'{movements}',(select jsonb_agg(coalesce((select r from jsonb_array_elements(result->'movements') r where r->>'id'=value->>'id'),value) order by ordinality) from jsonb_array_elements(old_movements) with ordinality x(value,ordinality)));
 end if;
 if kind in ('sale','debt','payment','purchase') then
  select value into d from jsonb_array_elements(result->'debts') where value->>'id'=case when kind='payment' then c->>'debtId' else op||'-debt' end;
  result:=jsonb_set(result,'{movements}',(select jsonb_agg(case when value->>'id'=op then value||jsonb_strip_nulls(jsonb_build_object('contactId',case when kind='debt' and cid='debt-temp-'||md5(op) then '' else coalesce(d->>'contactId',c->>'contactId','') end,'customerName',coalesce(d->>'customerName',value->>'customerName',c->>'customerName'),'side',coalesce(d->>'side','receivable'),'amount',case when kind='debt' then c->'amount' end)) else value end order by ordinality) from jsonb_array_elements(result->'movements') with ordinality x(value,ordinality)));
 end if;
 return result;
end $$;
revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
revoke all on function private.apply_store_command_before_debt_management(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;

-- Backfill explicit contact attribution using the actual linked debt only.
-- Financial figures and contact ownership are unchanged.
update public.store_crm_snapshots s set payload=jsonb_set(payload,'{movements}',(
 select coalesce(jsonb_agg(m||coalesce((select jsonb_strip_nulls(jsonb_build_object('contactId',d->>'contactId','customerName',coalesce(m->>'customerName',d->>'customerName'),'side',d->>'side','amount',case when m->>'kind'='opening' then d->'total' end)) from jsonb_array_elements(s.payload->'debts') d where d->>'id'=m->>'debtId'),'{}'::jsonb) order by ordinality),'[]'::jsonb)
 from jsonb_array_elements(payload->'movements') with ordinality x(m,ordinality)
)),updated_at=clock_timestamp();

-- Preserve the before/after evidence for edits and cancellations in the audit log.
create or replace function private.audit_debt_operation_changes() returns trigger
language plpgsql set search_path='' as $$
declare m jsonb; prior jsonb; actor text;
begin
 actor:=coalesce((select email from auth.users where id=new.updated_by),'Администратор');
 for m in select value from jsonb_array_elements(new.payload->'movements') loop
  select value into prior from jsonb_array_elements(old.payload->'movements') where value->>'id'=m->>'id';
  if prior is not null and prior is distinct from m then
   insert into private.store_crm_activity(org_id,at,actor_id,actor_label,entity_type,entity_id,entity_name,action,changes)
   values(new.org_id,new.updated_at,new.updated_by,actor,case when m->>'kind'='sale' then 'document' else 'debt' end,m->>'id',coalesce(m->>'documentNumber',m->>'customerName',m->>'title'),case when coalesce((m->>'voided')::boolean,false) then 'Аннулирована операция' else 'Изменена операция' end,jsonb_build_object('Операция',jsonb_build_object('before',prior-'cogs'-'lines','after',m-'cogs'-'lines')));
  end if;
 end loop;
 return new;
end $$;
revoke all on function private.audit_debt_operation_changes() from public,anon,authenticated;
create trigger store_crm_debt_operation_audit after update of payload on public.store_crm_snapshots for each row execute function private.audit_debt_operation_changes();


-- 20261003181706_fix_debt_history_restore_alias.sql
-- Qualify the correlated row explicitly; jsonb_array_elements also names its
-- default column 'value', which otherwise shadows the outer history row.
do $$
declare definition text;
begin
 definition:=pg_get_functiondef('private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)'::regprocedure);
 if position('select r from jsonb_array_elements(result->''movements'') r where r->>''id''=value->>''id''' in definition)=0 then
  raise exception 'UNEXPECTED_COMMAND_FUNCTION';
 end if;
 definition:=replace(definition,'select r from jsonb_array_elements(result->''movements'') r where r->>''id''=value->>''id''','select r.item from jsonb_array_elements(result->''movements'') r(item) where r.item->>''id''=x.value->>''id''');
 execute definition;
end $$;


-- 20261003182902_staff_reinvite_and_user_documents.sql
-- Allow admins to restore access for an account that already exists in Auth,
-- without creating another account or resetting its password.
create or replace function public.store_staff_add_email(p_email text,p_role text default 'CASHIER') returns jsonb
language plpgsql security definer set search_path='' as $$
declare member public.memberships; target_id uuid; normalized_email text:=lower(trim(p_email));
begin
 member:=private.store_member();
 if member.role not in ('OWNER','MANAGER') then raise exception 'ADMIN_REQUIRED'; end if;
 if normalized_email is null or length(normalized_email)>254 or normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then raise exception 'INVALID_EMAIL'; end if;
 if p_role is null or p_role not in ('MANAGER','CASHIER') then raise exception 'INVALID_STAFF_CHANGE'; end if;
 select id into target_id from auth.users where lower(email)=normalized_email;
 if target_id is null then raise exception 'EMAIL_NOT_FOUND'; end if;
 return public.store_staff('add',target_id,p_role);
end $$;
revoke all on function public.store_staff_add_email(text,text) from public,anon;
grant execute on function public.store_staff_add_email(text,text) to authenticated;

-- Keep the command API's store lock and role boundary. Only A4 sale editing
-- and cancellation gain user access; other mutations keep their existing roles.
-- Compare a user's expected document against the redacted version they received,
-- then calculate costs and stock from the authoritative, unredacted server state.
do $$
declare definition text;
begin
 definition:=pg_get_functiondef('private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)'::regprocedure);
 if position('if not is_admin then raise exception ''ADMIN_REQUIRED''; end if;' in definition)=0
  or position('private.apply_store_command_before_debt_management(working,c,op,stamp,is_admin)' in definition)=0 then
  raise exception 'UNEXPECTED_COMMAND_FUNCTION';
 end if;
 definition:=replace(definition,'if not is_admin then raise exception ''ADMIN_REQUIRED''; end if;','if not is_admin and kind<>''saleUpdate'' then raise exception ''ADMIN_REQUIRED''; end if;');
 definition:=replace(definition,'if m is distinct from c->''expectedMovement'' then',
  'if (case when not is_admin and kind=''saleUpdate'' then private.redact_store_crm_payload(jsonb_build_object(''products'',''[]''::jsonb,''movements'',jsonb_build_array(m)))#>''{movements,0}'' else m end) is distinct from c->''expectedMovement'' then');
 definition:=replace(definition,'private.apply_store_command_before_debt_management(working,c,op,stamp,is_admin)',
  'private.apply_store_command_before_debt_management(working,c,op,stamp,is_admin or kind=''saleVoid'')');
 execute definition;
end $$;


-- 20261004161048_optional_sale_documents.sql
-- Keep the existing command validation, store lock, ledger and role checks.
alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_document_options;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare result jsonb; kind text:=c->>'type'; sale_id text; original jsonb; seller text;
begin
 if kind='sale' and c ? 'documentEnabled' and jsonb_typeof(c->'documentEnabled') is distinct from 'boolean' then
  raise exception 'INVALID_DOCUMENT_OPTION';
 end if;
 result:=private.apply_store_command_before_document_options(s,c,op,stamp,is_admin);
 if kind='sale' then
  sale_id:=op;
  -- Ignore the client-supplied email: the authenticated account is authoritative.
  select email into seller from auth.users where id=auth.uid();
  result:=jsonb_set(result,'{movements}',(select jsonb_agg(
   case when value->>'id'=sale_id then value||jsonb_build_object(
    'documentEnabled',coalesce((c->>'documentEnabled')::boolean,true),
    'sellerEmail',coalesce(seller,'')) else value end order by ordinality)
   from jsonb_array_elements(result->'movements') with ordinality x(value,ordinality)));
 elsif kind='saleUpdate' then
  sale_id:=c->>'saleId';
  select value into original from jsonb_array_elements(s->'movements') where value->>'id'=sale_id;
  -- An edit must retain the original seller, even when another employee edits it.
  result:=jsonb_set(result,'{movements}',(select jsonb_agg(
   case when value->>'id'=sale_id then (value-'sellerEmail')||
    jsonb_strip_nulls(jsonb_build_object('sellerEmail',original->>'sellerEmail'))
   else value end order by ordinality)
   from jsonb_array_elements(result->'movements') with ordinality x(value,ordinality)));
 end if;
 return result;
end $$;
revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
revoke all on function private.apply_store_command_before_document_options(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;

-- Recover the original seller for older documents from the recorded sale author.
-- Do not guess from the current user or from the last editor of the snapshot.
update public.store_crm_snapshots s set payload=jsonb_set(s.payload,'{movements}',(
 select jsonb_agg(case when m->>'kind'='sale' and not m ? 'sellerEmail' and u.email is not null
  then m||jsonb_build_object('sellerEmail',u.email) else m end order by ordinality)
 from jsonb_array_elements(s.payload->'movements') with ordinality x(m,ordinality)
 left join private.store_commands c on c.org_id=s.org_id and c.id=m->>'id' and c.command->>'type'='sale'
 left join auth.users u on u.id=c.actor_id
)),updated_at=clock_timestamp()
where exists(select 1 from jsonb_array_elements(s.payload->'movements') m
 join private.store_commands c on c.org_id=s.org_id and c.id=m->>'id' and c.command->>'type'='sale'
 join auth.users u on u.id=c.actor_id
 where m->>'kind'='sale' and not m ? 'sellerEmail' and u.email is not null);


-- 20261004174853_admin_contact_crud.sql
alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_contact_crud;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare kind text:=c->>'type'; p jsonb; old_contact jsonb; cid text; pos integer;
begin
 if jsonb_typeof(c) is distinct from 'object' or op is null or length(op) not between 1 and 128 then raise exception 'INVALID_COMMAND'; end if;
 -- Archived contacts stay in the snapshot only to preserve historical links.
 cid:=case when kind='saleUpdate' then c#>>'{sale,contactId}' else c->>'contactId' end;
 if kind in ('sale','saleUpdate','debt','debtUpdate','purchase','contactConsent') and
  exists(select 1 from jsonb_array_elements(s->'contacts') x where x->>'id'=cid and coalesce((x->>'archived')::boolean,false)) then
  raise exception 'CONTACT_NOT_FOUND';
 end if;
 if kind not in ('contact','contactUpdate','contactDelete') then
  return private.apply_store_command_before_contact_crud(s,c,op,stamp,is_admin);
 end if;
 if kind<>'contact' and not is_admin then raise exception 'ADMIN_REQUIRED'; end if;
 if kind<>'contact' then
  cid:=case when kind='contactUpdate' then c#>>'{contact,id}' else c->>'contactId' end;
  select value,ordinality::int-1 into old_contact,pos from jsonb_array_elements(s->'contacts') with ordinality x(value,ordinality)
   where value->>'id'=cid and not coalesce((value->>'archived')::boolean,false);
  if old_contact is null then raise exception 'CONTACT_NOT_FOUND'; end if;
  if old_contact is distinct from c->'expectedContact' then raise exception 'CONTACT_CHANGED'; end if;
 end if;
 if kind='contactDelete' then
  if exists(select 1 from jsonb_array_elements(s->'debts') d where d->>'contactId'=cid and (d->>'total')::bigint>(d->>'paid')::bigint) then
   raise exception 'CONTACT_HAS_DEBT';
  end if;
  p:=old_contact||jsonb_build_object('archived',true,'archivedAt',stamp,'whatsappConsent',false,'consentAt',stamp);
 else
  p:=c->'contact';cid:=p->>'id';
  if jsonb_typeof(p) is distinct from 'object' or coalesce(length(trim(p->>'name')),0) not between 1 and 120
   or coalesce(p->>'phone','') !~ '^\+[1-9][0-9]{7,14}$' or coalesce(length(cid),0) not between 1 and 128 then
   raise exception 'INVALID_CONTACT';
  end if;
  if exists(select 1 from jsonb_array_elements(s->'contacts') x where
   (kind='contact' and x->>'id'=cid) or (x->>'id'<>cid and not coalesce((x->>'archived')::boolean,false) and x->>'phone'=p->>'phone')) then
   raise exception 'CONTACT_EXISTS';
  end if;
  p:=coalesce(old_contact,'{}'::jsonb)||jsonb_build_object('id',cid,'name',trim(p->>'name'),'phone',p->>'phone','note',left(coalesce(p->>'note',''),1000));
  if kind='contact' then p:=p||jsonb_build_object('whatsappConsent',false);
  elsif p->>'phone' is distinct from old_contact->>'phone' then
   p:=p||jsonb_build_object('whatsappConsent',false,'consentAt',stamp);
  end if;
 end if;
 if kind='contact' then s:=jsonb_set(s,'{contacts}',(s->'contacts')||jsonb_build_array(p));
 else s:=jsonb_set(s,array['contacts',pos::text],p);end if;
 return jsonb_set(s-'activity','{processed}',coalesce(s->'processed','[]'::jsonb)||to_jsonb(op));
end $$;
revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
revoke all on function private.apply_store_command_before_contact_crud(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;


-- 20261004175754_cumulative_goods_receipts.sql
-- Recover the old initial stock cost from the available inventory and sale snapshots.
-- Subsequent receipts retain their actual purchase cost instead of following catalogue repricing.
update public.store_crm_snapshots s set payload=jsonb_set(s.payload,'{products}',(
 select coalesce(jsonb_agg(p||jsonb_build_object('receivedCost',coalesce((p->>'receivedCost')::bigint,
  (p->>'stock')::bigint*(p->>'cost')::bigint+coalesce((
   select sum((l->>'qty')::bigint*(l->>'cost')::bigint)
   from jsonb_array_elements(s.payload->'movements') m
   cross join lateral jsonb_array_elements(coalesce(m->'lines','[]'::jsonb)) l
   where m->>'kind'='sale' and not coalesce((m->>'voided')::boolean,false) and l->>'productId'=p->>'id'
  ),0))) order by ordinality),'[]'::jsonb)
 from jsonb_array_elements(s.payload->'products') with ordinality x(p,ordinality)
)),updated_at=clock_timestamp()
where exists(select 1 from jsonb_array_elements(s.payload->'products') p where not p ? 'receivedCost');

alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_goods_receipts;
create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare result jsonb; kind text:=c->>'type'; pid text; old_product jsonb; received bigint; added bigint; pos integer;
begin
 result:=private.apply_store_command_before_goods_receipts(s,c,op,stamp,is_admin);
 if kind not in ('product','productUpdate','purchase') then return result;end if;
 pid:=case when kind='purchase' then c->>'productId' else c#>>'{product,id}' end;
 select value into old_product from jsonb_array_elements(s->'products') where value->>'id'=pid;
 if kind='product' then received:=(c#>>'{product,stock}')::bigint*(c#>>'{product,cost}')::bigint;
 else
  received:=coalesce((old_product->>'receivedCost')::bigint,
   (old_product->>'stock')::bigint*(old_product->>'cost')::bigint+coalesce((
    select sum((l->>'qty')::bigint*(l->>'cost')::bigint)
    from jsonb_array_elements(s->'movements') m
    cross join lateral jsonb_array_elements(coalesce(m->'lines','[]'::jsonb)) l
    where m->>'kind'='sale' and not coalesce((m->>'voided')::boolean,false) and l->>'productId'=pid),0));
  if kind='purchase' then added:=(c->>'qty')::bigint*(c->>'cost')::bigint;
  else added:=greatest(0,(c#>>'{product,stock}')::bigint-(old_product->>'stock')::bigint)*(c#>>'{product,cost}')::bigint;end if;
  received:=received+added;
 end if;
 if received>9007199254740991 then raise exception 'INVALID_NUMBER';end if;
 select ordinality::int-1 into pos from jsonb_array_elements(result->'products') with ordinality x(value,ordinality) where value->>'id'=pid;
 return jsonb_set(result,array['products',pos::text,'receivedCost'],to_jsonb(received));
end $$;
revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
revoke all on function private.apply_store_command_before_goods_receipts(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;

-- Purchase amounts remain hidden from ordinary users, including offline snapshots.
do $$
declare definition text;
begin
 definition:=pg_get_functiondef('private.redact_store_crm_payload(jsonb)'::regprocedure);
 if position('jsonb_set(p.value,' in definition)=0 then raise exception 'UNEXPECTED_REDACTION_FUNCTION';end if;
 definition:=replace(definition,'jsonb_set(p.value,','jsonb_set(p.value-''receivedCost'',');
 execute definition;
end $$;


-- 20261006161109_drafts_and_account_logins.sql
-- Logins are authoritative, unique and independent of editable user metadata.
create table private.store_logins (
 user_id uuid primary key references auth.users(id) on delete cascade,
 login text not null unique check(login ~ '^[a-z0-9][a-z0-9_.-]{2,31}$')
);
alter table private.store_logins enable row level security;
revoke all on private.store_logins from public,anon,authenticated;

do $$
declare u record; candidate text; base text;
begin
 for u in select id,email from auth.users order by created_at,id loop
  base:=left(regexp_replace(lower(split_part(coalesce(u.email,''),'@',1)),'[^a-z0-9_.-]','','g'),32);
  if base !~ '^[a-z0-9][a-z0-9_.-]{2,31}$' then base:='user_'||replace(u.id::text,'-',''); end if;
  candidate:=left(base,32);
  if exists(select 1 from private.store_logins where login=candidate) then candidate:=left(base,19)||'_'||left(replace(u.id::text,'-',''),12); end if;
  insert into private.store_logins values(u.id,candidate);
 end loop;
end $$;

create function public.store_my_login() returns text language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
 return (select login from private.store_logins where user_id=auth.uid());
end $$;
revoke all on function public.store_my_login() from public,anon;
grant execute on function public.store_my_login() to authenticated;

-- Only the login edge function may resolve credentials; never publish email lookups.
create function public.store_login_email(p_login text) returns text language sql security definer set search_path='' as $$
 select u.email from private.store_logins l join auth.users u on u.id=l.user_id where l.login=lower(trim(p_login))
$$;
revoke all on function public.store_login_email(text) from public,anon,authenticated;
grant execute on function public.store_login_email(text) to service_role;
create function public.store_register_login(p_user uuid,p_login text) returns void language plpgsql security definer set search_path='' as $$
declare chosen text:=p_login;
begin
 if chosen is null then
  select left(regexp_replace(lower(split_part(email,'@',1)),'[^a-z0-9_.-]','','g'),32) into chosen from auth.users where id=p_user;
  if chosen is null or chosen !~ '^[a-z0-9][a-z0-9_.-]{2,31}$' then chosen:='user_'||left(replace(p_user::text,'-',''),27); end if;
  if exists(select 1 from private.store_logins where login=chosen) then chosen:=left(chosen,19)||'_'||left(replace(p_user::text,'-',''),12); end if;
 end if;
 if chosen !~ '^[a-z0-9][a-z0-9_.-]{2,31}$' then raise exception 'INVALID_LOGIN'; end if;
 insert into private.store_logins values(p_user,chosen);
end $$;
revoke all on function public.store_register_login(uuid,text) from public,anon,authenticated;
grant execute on function public.store_register_login(uuid,text) to service_role;

-- Preserve staff permission checks, change only the returned identity label.
do $$
declare definition text;
begin
 definition:=pg_get_functiondef('public.store_staff(text,uuid,text)'::regprocedure);
 if position('''email'',u.email' in definition)=0 then raise exception 'UNEXPECTED_STAFF_FUNCTION'; end if;
 definition:=replace(definition,'''email'',u.email','''email'',u.email,''login'',(select login from private.store_logins where user_id=u.id)');
 execute definition;
end $$;
create function public.store_staff_add_login(p_login text,p_role text default 'CASHIER') returns jsonb
language plpgsql security definer set search_path='' as $$
declare member public.memberships; target uuid;
begin
 member:=private.store_member();
 if member.role not in ('OWNER','MANAGER') then raise exception 'ADMIN_REQUIRED'; end if;
 select user_id into target from private.store_logins where login=lower(trim(p_login));
 if target is null then raise exception 'LOGIN_NOT_FOUND'; end if;
 return public.store_staff('add',target,p_role);
end $$;
revoke all on function public.store_staff_add_login(text,text) from public,anon;
grant execute on function public.store_staff_add_login(text,text) to authenticated;

create function private.store_activity_login() returns trigger language plpgsql security definer set search_path='' as $$
begin
 new.actor_label:=coalesce((select login from private.store_logins where user_id=new.actor_id),'Пользователь');
 return new;
end $$;
revoke all on function private.store_activity_login() from public,anon,authenticated;
create trigger store_activity_login before insert on private.store_crm_activity for each row execute function private.store_activity_login();
update private.store_crm_activity a set actor_label=l.login from private.store_logins l where l.user_id=a.actor_id;

-- Store drafts within the locked snapshot. Financial fields change only on confirmation.
alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean) rename to apply_store_command_before_drafts;
create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare kind text:=c->>'type'; drafts jsonb; d jsonb; result jsonb; original jsonb; actor text; draft_id text:=c->>'draftId'; pair record;
begin
 if jsonb_typeof(c) is distinct from 'object' or op is null or length(op) not between 1 and 128 then raise exception 'INVALID_COMMAND'; end if;
 select login into actor from private.store_logins where user_id=auth.uid();
 select coalesce(jsonb_agg(value order by ordinality),'[]'::jsonb) into drafts
 from jsonb_array_elements(coalesce(s->'drafts','[]'::jsonb)) with ordinality x(value,ordinality)
 where (value->>'expiresAt')::timestamptz>stamp;
 s:=jsonb_set(s,'{drafts}',drafts,true);
 if kind='draftSave' then
  if c->>'kind' is null or c->>'kind' not in ('payment','receipt') or jsonb_typeof(c->'values') is distinct from 'object' or jsonb_typeof(c->'cart') is distinct from 'object' or octet_length(jsonb_build_object('values',c->'values','cart',c->'cart')::text)>32000 then raise exception 'INVALID_DRAFT'; end if;
  for pair in select * from jsonb_each(c->'values') loop
   if pair.key not in ('paid','amount','debtId','paymentMethod','discountPercent','contactId','customerName','due','dueTime','documentEnabled') or jsonb_typeof(pair.value)<>'string' or length(pair.value#>>'{}')>512 then raise exception 'INVALID_DRAFT'; end if;
  end loop;
  for pair in select * from jsonb_each(c->'cart') loop
   if length(pair.key) not between 1 and 128 or private.crm_number(pair.value,1000000)=0 then raise exception 'INVALID_DRAFT'; end if;
  end loop;
  if draft_id is not null then
   select value into original from jsonb_array_elements(drafts) where value->>'id'=draft_id;
   if original is null then raise exception 'DRAFT_EXPIRED'; end if;
   if original is distinct from c->'expectedDraft' then raise exception 'STALE_STATE'; end if;
   if original->>'kind' is distinct from c->>'kind' then raise exception 'INVALID_DRAFT'; end if;
   select coalesce(jsonb_agg(value order by ordinality),'[]'::jsonb) into drafts from jsonb_array_elements(drafts) with ordinality x(value,ordinality) where value->>'id'<>draft_id;
  elsif jsonb_array_length(drafts)>=200 then raise exception 'DRAFT_LIMIT'; end if;
  d:=coalesce(original,jsonb_build_object('id',op,'kind',c->>'kind','at',stamp,'expiresAt',stamp+interval '30 days','authorLogin',coalesce(actor,'Пользователь')))||jsonb_build_object('values',c->'values','cart',c->'cart');
  s:=jsonb_set(s,'{drafts}',drafts||jsonb_build_array(d));
  return jsonb_set(s,'{processed}',coalesce(s->'processed','[]'::jsonb)||to_jsonb(op));
 end if;
 if kind='draftDelete' or draft_id is not null then
  select value into d from jsonb_array_elements(drafts) where value->>'id'=draft_id;
  if d is null then raise exception 'DRAFT_EXPIRED'; end if;
  if kind<>'draftDelete' and (kind not in ('sale','payment') or (kind='sale' and d->>'kind'<>'receipt') or (kind='payment' and d->>'kind'<>'payment')) then raise exception 'INVALID_DRAFT'; end if;
  select coalesce(jsonb_agg(value order by ordinality),'[]'::jsonb) into drafts from jsonb_array_elements(drafts) with ordinality x(value,ordinality) where value->>'id'<>draft_id;
  s:=jsonb_set(s,'{drafts}',drafts);
  if kind='draftDelete' then return jsonb_set(s,'{processed}',coalesce(s->'processed','[]'::jsonb)||to_jsonb(op)); end if;
 end if;
 result:=private.apply_store_command_before_drafts(s,c-'draftId',op,stamp,is_admin);
 if kind in ('sale','saleUpdate') then
  if kind='saleUpdate' then select value into original from jsonb_array_elements(s->'movements') where value->>'id'=c->>'saleId'; end if;
  result:=jsonb_set(result,'{movements}',(select jsonb_agg(case when value->>'id'=case when kind='sale' then op else c->>'saleId' end
   then value||jsonb_build_object('sellerLogin',case when kind='sale' then actor else original->>'sellerLogin' end) else value end order by ordinality)
   from jsonb_array_elements(result->'movements') with ordinality x(value,ordinality)));
 end if;
 return result;
end $$;
revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
revoke all on function private.apply_store_command_before_drafts(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;

update public.store_crm_snapshots s set payload=jsonb_set(s.payload,'{movements}',(
 select coalesce(jsonb_agg(case when m->>'kind'='sale' then m||jsonb_strip_nulls(jsonb_build_object('sellerLogin',l.login)) else m end order by ordinality),'[]'::jsonb)
 from jsonb_array_elements(s.payload->'movements') with ordinality x(m,ordinality)
 left join auth.users u on lower(u.email)=lower(m->>'sellerEmail')
 left join private.store_logins l on l.user_id=u.id
)),updated_at=clock_timestamp();

-- Filter expired drafts on every read, including the conditional refresh API.
alter function public.get_store_crm_context() rename to get_store_crm_context_before_drafts;
create function public.get_store_crm_context() returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; drafts jsonb;
begin
 result:=public.get_store_crm_context_before_drafts();
 if result->'payload' is distinct from 'null'::jsonb then
  select coalesce(jsonb_agg(value order by ordinality),'[]'::jsonb) into drafts from jsonb_array_elements(coalesce(result#>'{payload,drafts}','[]'::jsonb)) with ordinality x(value,ordinality) where (value->>'expiresAt')::timestamptz>clock_timestamp();
  result:=jsonb_set(result,'{payload,drafts}',drafts,true);
 end if;
 return result;
end $$;
revoke all on function public.get_store_crm_context_before_drafts() from public,anon,authenticated;
revoke all on function public.get_store_crm_context() from public,anon;
grant execute on function public.get_store_crm_context() to authenticated;

do $$
declare definition text;
begin
 definition:=pg_get_functiondef('public.get_store_crm_if_changed(uuid,timestamptz,text,bigint)'::regprocedure);
 definition:=replace(definition,'if p_org_id=member.org_id','if not exists(select 1 from public.store_crm_snapshots snap, lateral jsonb_array_elements(coalesce(snap.payload->''drafts'',''[]''::jsonb)) d where snap.org_id=member.org_id and (d->>''expiresAt'')::timestamptz<=clock_timestamp()) and p_org_id=member.org_id');
 execute definition;
end $$;


-- 20261006162734_draft_payment_options.sql
-- A sale can be saved as a payment draft (without A4) or a receipt draft (with A4).
do $$
declare definition text;
begin
 definition:=pg_get_functiondef('private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)'::regprocedure);
 if position('(kind=''sale'' and d->>''kind''<>''receipt'') or ' in definition)=0 then raise exception 'UNEXPECTED_DRAFT_FUNCTION'; end if;
 definition:=replace(definition,'(kind=''sale'' and d->>''kind''<>''receipt'') or ','');
 execute definition;
end $$;


-- 20261010160644_report_expense_editing.sql
-- Preserve the existing RPC lock, role checks and idempotent command ledger.
alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_expense_editing;
create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare kind text:=c->>'type'; result jsonb; m jsonb; pos integer; amount bigint;
 category text; note text; expense_date text; expense_at timestamptz;
begin
 if kind not in ('expense','expenseUpdate') then
  return private.apply_store_command_before_expense_editing(s,c,op,stamp,is_admin);
 end if;
 if jsonb_typeof(c) is distinct from 'object' or op is null or length(op) not between 1 and 128 then raise exception 'INVALID_COMMAND';end if;
 if kind='expenseUpdate' and not is_admin then raise exception 'ADMIN_REQUIRED';end if;
 amount:=private.crm_number(c->'amount');
 category:=trim(coalesce(c->>'category',''));note:=trim(coalesce(c->>'note',''));
 if amount=0 or length(category) not between 1 and 100 or length(note)>200 then raise exception 'INVALID_EXPENSE';end if;
 if kind='expenseUpdate' or c ? 'date' then
  expense_date:=private.crm_due(c->>'date');
  expense_at:=(expense_date||'T12:00:00+06:00')::timestamptz;
 else expense_at:=stamp;end if;
 if kind='expense' then
  result:=private.apply_store_command_before_expense_editing(s,c,op,stamp,is_admin);
  select ordinality::int-1 into pos from jsonb_array_elements(result->'movements') with ordinality x(value,ordinality) where value->>'id'=op;
  return jsonb_set(result,array['movements',pos::text,'at'],to_jsonb(expense_at));
 end if;
 select value,ordinality::int-1 into m,pos from jsonb_array_elements(s->'movements') with ordinality x(value,ordinality)
  where value->>'id'=c->>'expenseId' and value->>'kind'='expense' and not coalesce((value->>'voided')::boolean,false);
 if m is null then raise exception 'EXPENSE_NOT_FOUND';end if;
 if m is distinct from c->'expectedMovement' then raise exception 'STALE_STATE';end if;
 -- Previous values come from the server snapshot, never from client history.
 m:=m||jsonb_build_object('expenseHistory',coalesce(m->'expenseHistory','[]'::jsonb)||jsonb_build_array(
  jsonb_build_object('changedAt',stamp,'at',m->'at','amount',m->'expense','category',m->'category','note',m->'title')),
  'at',expense_at,'expense',amount,'cash',-amount,'category',category,'title',coalesce(nullif(note,''),category));
 result:=jsonb_set(s-'activity',array['movements',pos::text],m);
 return jsonb_set(result,'{processed}',coalesce(s->'processed','[]'::jsonb)||to_jsonb(op));
end $$;
revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
revoke all on function private.apply_store_command_before_expense_editing(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;


-- 20261010161123_reduce_duplicate_sync_traffic.sql
-- Older and current clients merge root activity into the payload on receipt.
-- Transmit it once, preserving every history record and permission check.
do $$
declare definition text;
begin
 definition:=pg_get_functiondef('public.get_store_crm_context()'::regprocedure);
 if position('return result;' in definition)=0 then raise exception 'UNEXPECTED_CONTEXT_FUNCTION';end if;
 definition:=replace(definition,'return result;',
  'if jsonb_typeof(result->''payload'')=''object'' and result ? ''activity'' then result:=jsonb_set(result,''{payload}'',(result->''payload'')-''activity'');end if; return result;');
 execute definition;
end $$;


-- 20261010164743_sale_returns.sql
-- Returns remain separate events; original prices, payments and dates are retained.
alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_returns;
create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare kind text:=c->>'type'; sale jsonb; expected jsonb; sale_pos integer;
 d jsonb; debt_pos integer; target text; item jsonb; original jsonb; product jsonb; product_pos integer;
 selected jsonb:='[]'; qty bigint; returned_qty bigint; stock bigint;
 subtotal numeric; selected_subtotal numeric:=0; previous_subtotal numeric; previous_value bigint;
 amount bigint; cost bigint:=0; outstanding bigint:=0; debt_reduction bigint; refund bigint; m jsonb;
begin
 if kind in ('saleVoid','saleUpdate','debtVoid','debtUpdate','paymentVoid','paymentUpdate') then
  target:=coalesce(c->>'saleId',c->>'debtId');
  if c ? 'paymentId' then select value->>'debtId' into target from jsonb_array_elements(s->'movements') where value->>'id'=c->>'paymentId';end if;
  if exists(select 1 from jsonb_array_elements(s->'movements') r where r->>'kind'='return' and not coalesce((r->>'voided')::boolean,false) and (r->>'saleId'=target or r->>'debtId'=target)) then raise exception 'SALE_HAS_RETURNS';end if;
 end if;
 if kind<>'saleReturn' then return private.apply_store_command_before_returns(s,c,op,stamp,is_admin);end if;
 if jsonb_typeof(c) is distinct from 'object' or op is null or length(op) not between 1 and 128 then raise exception 'INVALID_COMMAND';end if;
 if s->'processed' ? op then return s;end if;
 if c->>'paymentMethod' not in ('cash','transfer') or c->>'paymentMethod' is null then raise exception 'INVALID_PAYMENT_METHOD';end if;
 select value,ordinality::int-1 into sale,sale_pos from jsonb_array_elements(s->'movements') with ordinality x(value,ordinality) where value->>'id'=c->>'saleId' and value->>'kind'='sale' and not coalesce((value->>'voided')::boolean,false);
 if sale is null or jsonb_typeof(sale->'lines') is distinct from 'array' or jsonb_array_length(sale->'lines')=0 then raise exception 'DOCUMENT_NOT_FOUND';end if;
 expected:=sale;
 if not is_admin then expected:=private.redact_store_crm_payload(jsonb_build_object('products','[]'::jsonb,'movements',jsonb_build_array(sale)))#>'{movements,0}';end if;
 if expected is distinct from c->'expectedMovement' then raise exception 'STALE_STATE';end if;
 if jsonb_typeof(c->'lines') is distinct from 'array' or jsonb_array_length(c->'lines') not between 1 and 10000 then raise exception 'INVALID_RETURN';end if;
 for item in select value from jsonb_array_elements(c->'lines') loop
  qty:=private.crm_number(item->'qty',1000000);
  if qty=0 or coalesce(item->>'productId','')='' then raise exception 'INVALID_RETURN';end if;
 end loop;
 for item in select jsonb_build_object('productId',value->>'productId','qty',sum((value->>'qty')::bigint)) from jsonb_array_elements(c->'lines') group by value->>'productId' loop
  qty:=(item->>'qty')::bigint;
  select value into original from jsonb_array_elements(sale->'lines') where value->>'productId'=item->>'productId';
  select coalesce(sum((l->>'qty')::bigint),0) into returned_qty from jsonb_array_elements(s->'movements') r cross join lateral jsonb_array_elements(coalesce(r->'lines','[]'::jsonb)) l where r->>'kind'='return' and r->>'saleId'=sale->>'id' and not coalesce((r->>'voided')::boolean,false) and l->>'productId'=item->>'productId';
  if original is null or qty>(original->>'qty')::bigint-returned_qty then raise exception 'RETURN_EXCEEDS_SALE';end if;
  select value,ordinality::int-1 into product,product_pos from jsonb_array_elements(s->'products') with ordinality x(value,ordinality) where value->>'id'=item->>'productId';
  if product is null then raise exception 'PRODUCT_NOT_FOUND';end if;
  stock:=(product->>'stock')::bigint+qty;
  if stock>1000000 then raise exception 'INVALID_QUANTITY';end if;
  s:=jsonb_set(s,array['products',product_pos::text,'stock'],to_jsonb(stock));
  selected:=selected||jsonb_build_array(original||jsonb_build_object('qty',qty));
  selected_subtotal:=selected_subtotal+qty*(original->>'price')::numeric;
  cost:=cost+qty*(original->>'cost')::bigint;
 end loop;
 select sum((value->>'qty')::numeric*(value->>'price')::numeric) into subtotal from jsonb_array_elements(sale->'lines');
 select coalesce(sum(-(r->>'revenue')::bigint),0) into previous_value from jsonb_array_elements(s->'movements') r where r->>'kind'='return' and r->>'saleId'=sale->>'id' and not coalesce((r->>'voided')::boolean,false);
 select coalesce(sum((l->>'qty')::numeric*(l->>'price')::numeric),0) into previous_subtotal from jsonb_array_elements(s->'movements') r cross join lateral jsonb_array_elements(coalesce(r->'lines','[]'::jsonb)) l where r->>'kind'='return' and r->>'saleId'=sale->>'id' and not coalesce((r->>'voided')::boolean,false);
 amount:=case when subtotal=0 then 0 else round((sale->>'revenue')::numeric*(previous_subtotal+selected_subtotal)/subtotal)::bigint-previous_value end;
 if amount<0 or amount+previous_value>(sale->>'revenue')::bigint then raise exception 'INVALID_RETURN';end if;
 if sale->>'debtId' is not null then
  select value,ordinality::int-1 into d,debt_pos from jsonb_array_elements(s->'debts') with ordinality x(value,ordinality) where value->>'id'=sale->>'debtId';
  if d is null or d->>'side'<>'receivable' then raise exception 'DEBT_NOT_FOUND';end if;
  if d is distinct from c->'expectedDebt' then raise exception 'STALE_STATE';end if;
  outstanding:=(d->>'total')::bigint-(d->>'paid')::bigint;
 end if;
 debt_reduction:=least(outstanding,amount);refund:=amount-debt_reduction;
 if d is not null then s:=jsonb_set(s,array['debts',debt_pos::text,'total'],to_jsonb((d->>'total')::bigint-debt_reduction));end if;
 sale:=sale||jsonb_build_object('returnRevision',coalesce((sale->>'returnRevision')::integer,0)+1);
 s:=jsonb_set(s,array['movements',sale_pos::text],sale);
 m:=jsonb_strip_nulls(jsonb_build_object('id',op,'at',stamp,'kind','return','title','Возврат · '||coalesce(sale->>'documentNumber',sale->>'title'),
  'saleId',sale->>'id','debtId',sale->>'debtId','contactId',coalesce(d->>'contactId',sale->>'contactId'),'customerName',coalesce(d->>'customerName',sale->>'customerName'),
  'category','Возвраты','paymentMethod',c->>'paymentMethod','lines',selected,'cash',-refund,'revenue',-amount,'cogs',-cost,'expense',0,'debtReduction',debt_reduction));
 s:=jsonb_set(s-'activity','{movements}',(s->'movements')||jsonb_build_array(m));
 return jsonb_set(s,'{processed}',coalesce(s->'processed','[]'::jsonb)||to_jsonb(op));
end $$;
revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
revoke all on function private.apply_store_command_before_returns(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;


-- 20261018164118_selective_product_discounts.sql
-- Preserve the existing role, stock, stale-state, idempotency and debt checks.
do $migration$
declare source text; updated text;
begin
 source:=pg_get_functiondef('private.apply_store_command_before_expense_editing(jsonb,jsonb,text,timestamptz,boolean)'::regprocedure);
 updated:=replace(source,'if pair.key not in (','if (pair.key not in (');
 updated:=replace(updated,'''documentEnabled'') or jsonb_typeof(pair.value)', '''documentEnabled'') and (pair.key not like ''lineDiscount:%'' or length(pair.key)>141)) or jsonb_typeof(pair.value)');
 if updated=source or position('lineDiscount:%' in updated)=0 then raise exception 'UNEXPECTED_DRAFT_FUNCTION';end if;
 execute updated;

 source:=pg_get_functiondef('private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)'::regprocedure);
 updated:=replace(source,'refund bigint; m jsonb;','refund bigint; m jsonb; line_discount bigint; selected_net bigint:=0;');
 updated:=replace(updated,'selected:=selected||jsonb_build_array(original||jsonb_build_object(''qty'',qty));',
 $replace$if original ? 'discount' then
   line_discount:=round((original->>'discount')::numeric*(returned_qty+qty)/(original->>'qty')::numeric)::bigint-round((original->>'discount')::numeric*returned_qty/(original->>'qty')::numeric)::bigint;
   selected_net:=selected_net+qty*(original->>'price')::bigint-line_discount;
   selected:=selected||jsonb_build_array(original||jsonb_build_object('qty',qty,'discount',line_discount));
  else selected:=selected||jsonb_build_array(original||jsonb_build_object('qty',qty));end if;$replace$);
 updated:=replace(updated,'amount:=case when subtotal=0 then 0 else round((sale->>''revenue'')::numeric*(previous_subtotal+selected_subtotal)/subtotal)::bigint-previous_value end;',
 'if exists(select 1 from jsonb_array_elements(sale->''lines'') l where l ? ''discount'') then amount:=selected_net;else amount:=case when subtotal=0 then 0 else round((sale->>''revenue'')::numeric*(previous_subtotal+selected_subtotal)/subtotal)::bigint-previous_value end;end if;');
 if updated=source or position('line_discount:=round' in updated)=0 or position('then amount:=selected_net' in updated)=0 then raise exception 'UNEXPECTED_RETURN_FUNCTION';end if;
 execute updated;
end $migration$;

alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean) rename to apply_store_command_before_line_discounts;
create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare l jsonb; p jsonb; row_data jsonb; lines jsonb:='[]'; result jsonb;
 qty bigint; rate bigint; amount bigint; discount bigint:=0;
begin
 if c->>'type' is distinct from 'sale' or jsonb_typeof(c->'lines') is distinct from 'array' then
  return private.apply_store_command_before_line_discounts(s,c,op,stamp,is_admin);
 end if;
 if not exists(select 1 from jsonb_array_elements(c->'lines') x where x ? 'discountPercent') then
  return private.apply_store_command_before_line_discounts(s,c,op,stamp,is_admin);
 end if;
 if s->'processed' ? op then return s;end if;
 if jsonb_array_length(c->'lines') not between 1 and 500 then raise exception 'INVALID_LINES';end if;
 for l in select value from jsonb_array_elements(c->'lines') loop
  perform private.crm_number(l->'qty',1000000);
  perform private.crm_number(coalesce(l->'discountPercent','0'::jsonb),10000);
 end loop;
 if exists(select 1 from jsonb_array_elements(c->'lines') x group by x->>'productId' having count(distinct coalesce(x->>'discountPercent','0')::numeric)>1) then raise exception 'INVALID_DISCOUNT_PERCENT';end if;
 for l in select jsonb_build_object('productId',x->>'productId','qty',sum((x->>'qty')::bigint),'rate',max(coalesce(x->>'discountPercent','0')::bigint)) from jsonb_array_elements(c->'lines') x group by x->>'productId' loop
  qty:=private.crm_number(l->'qty',1000000);rate:=(l->>'rate')::bigint;
  select value into p from jsonb_array_elements(s->'products') where value->>'id'=l->>'productId';
  if p is null then raise exception 'PRODUCT_NOT_FOUND';end if;
  amount:=round(qty*(p->>'price')::numeric*rate/10000)::bigint;discount:=discount+amount;
  lines:=lines||jsonb_build_array(jsonb_build_object('productId',l->>'productId','discount',amount,'discountPercent',rate));
 end loop;
 if c ? 'discount' and private.crm_number(c->'discount')<>discount then raise exception 'INVALID_DISCOUNT';end if;
 if c ? 'discountPercent' and private.crm_number(c->'discountPercent',10000)<>0 then raise exception 'INVALID_DISCOUNT_PERCENT';end if;
 result:=private.apply_store_command_before_line_discounts(s,(c-'discountPercent')||jsonb_build_object('discount',discount),op,stamp,is_admin);
 result:=jsonb_set(result,'{movements}',(select jsonb_agg(case when m->>'id'=op and m->>'kind'='sale' then jsonb_set(m-'discountPercent','{lines}',(select jsonb_agg(item||coalesce((select d-'productId' from jsonb_array_elements(lines) d where d->>'productId'=item->>'productId'),'{}'::jsonb) order by ordinality) from jsonb_array_elements(m->'lines') with ordinality x(item,ordinality))) else m end order by ordinality) from jsonb_array_elements(result->'movements') with ordinality x(m,ordinality)));
 return result;
end $$;
revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
revoke all on function private.apply_store_command_before_line_discounts(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;


-- 20261018165318_preserve_selective_discounts_on_sale_edit.sql
-- Editing a sale removes its old movement before rebuilding the same ID.
-- Public command replay remains protected by the command ledger.
do $$
declare source text; updated text;
begin
 source:=pg_get_functiondef('private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)'::regprocedure);
 updated:=replace(source,'if s->''processed'' ? op then return s;end if;',
 'if s->''processed'' ? op and exists(select 1 from jsonb_array_elements(s->''movements'') m where m->>''id''=op and not coalesce((m->>''voided'')::boolean,false)) then return s;end if;');
 if updated=source then raise exception 'UNEXPECTED_LINE_DISCOUNT_FUNCTION';end if;
 execute updated;
end $$;


-- 20261020092150_assistant_role_access.sql
-- A small role lookup; no staff list or working-store snapshot is loaded.
-- SECURITY DEFINER is needed for the private guard, which checks auth.uid()
-- and requires exactly one store membership before returning any role.
create or replace function public.store_assistant_access() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare member public.memberships;
begin
 member:=private.store_member();
 return jsonb_build_object('role',case when member.role in ('OWNER','MANAGER') then 'admin' else 'user' end);
end;
$$;
revoke all on function public.store_assistant_access() from public,anon;
grant execute on function public.store_assistant_access() to authenticated;


-- 20261031144233_abdulloh_line_discounts.sql
-- The discount and sale-edit changes are already applied by
-- 20261018164118_selective_product_discounts.sql and
-- 20261018165318_preserve_selective_discounts_on_sale_edit.sql.
-- The original variant targets another database's wholesale function and cannot be replayed here.


-- 20261031150559_receipt_details.sql
-- Store receipt details in the existing versioned snapshot and command ledger.
alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean) rename to apply_store_command_before_receipt_details;
create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare details jsonb; expected jsonb; address text; instagram text;
begin
 if c->>'type' is distinct from 'receiptDetails' then
  return private.apply_store_command_before_receipt_details(s,c,op,stamp,is_admin);
 end if;
 if not is_admin then raise exception 'ADMIN_REQUIRED';end if;
 if op is null or length(op) not between 1 and 128 then raise exception 'INVALID_COMMAND';end if;
 if jsonb_typeof(c->'address') is distinct from 'string' or jsonb_typeof(c->'instagram') is distinct from 'string' or jsonb_typeof(c->'expected') is distinct from 'object' then raise exception 'INVALID_RECEIPT_DETAILS';end if;
 address:=btrim(c->>'address');instagram:=btrim(c->>'instagram');
 if length(address)>200 or length(instagram)>100 then raise exception 'INVALID_RECEIPT_DETAILS';end if;
 details:=jsonb_build_object('address',coalesce(s#>>'{receiptDetails,address}',''),'instagram',coalesce(s#>>'{receiptDetails,instagram}',''));
 expected:=c->'expected';
 if details is distinct from expected then raise exception 'STALE_RECEIPT_DETAILS';end if;
 return jsonb_set(jsonb_set(s,'{receiptDetails}',jsonb_build_object('address',address,'instagram',instagram),true),'{processed}',coalesce(s->'processed','[]'::jsonb)||to_jsonb(op),true);
end $$;
revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
revoke all on function private.apply_store_command_before_receipt_details(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;


-- 20261102193212_store_name_settings.sql
alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean) rename to apply_store_command_before_store_name;
create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean) returns jsonb language plpgsql set search_path='' as $$
declare new_name text;
begin
 if c->>'type' is distinct from 'storeName' then return private.apply_store_command_before_store_name(s,c,op,stamp,is_admin); end if;
 if not is_admin then raise exception 'ADMIN_REQUIRED'; end if;
 if op is null or length(op) not between 1 and 128 then raise exception 'INVALID_COMMAND'; end if;
 if jsonb_typeof(c->'name') is distinct from 'string' or jsonb_typeof(c->'expected') is distinct from 'string' then raise exception 'INVALID_STORE_NAME'; end if;
 new_name:=btrim(c->>'name');
 if length(new_name) not between 1 and 80 then raise exception 'INVALID_STORE_NAME'; end if;
 if coalesce(s->>'name','') is distinct from c->>'expected' then raise exception 'STALE_STORE_NAME'; end if;
 return jsonb_set(jsonb_set(s,'{name}',to_jsonb(new_name),true),'{processed}',coalesce(s->'processed','[]'::jsonb)||to_jsonb(op),true);
end $$;
revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
revoke all on function private.apply_store_command_before_store_name(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;


-- 20261102195858_fix_photo_access.sql
-- Photo access checks membership without exposing the membership table.
create schema if not exists photo_access;
revoke all on schema photo_access from public, anon, authenticated;
grant usage on schema photo_access to authenticated;
create function photo_access.is_member(folder text) returns boolean
language sql stable security definer set search_path = '' as $$
 select (select auth.uid()) is not null and exists (
  select 1 from public.memberships m
  where m.user_id=(select auth.uid()) and m.org_id::text=folder
    and m.role in ('OWNER','MANAGER','CASHIER','WAREHOUSEMAN','OBSERVER')
 );
$$;
revoke all on function photo_access.is_member(text) from public,anon,authenticated;
grant execute on function photo_access.is_member(text) to authenticated;
drop policy if exists "Store members select product photos" on storage.objects;
drop policy if exists "Store members upload product photos" on storage.objects;
create policy "Store members select product photos" on storage.objects for select to authenticated
 using (bucket_id='product-photos' and photo_access.is_member((storage.foldername(name))[1]));
create policy "Store members upload product photos" on storage.objects for insert to authenticated
 with check (bucket_id='product-photos' and photo_access.is_member((storage.foldername(name))[1]));


-- 20261105093244_mixshop_product_articles.sql
-- Keep articles separate from scanned QR/barcodes. Existing callers can omit the field.
alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_articles;
create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare result jsonb; article text; pos integer; kind text:=c->>'type';
begin
 if kind in ('product','productUpdate') and c->'product' ? 'article' then
  if jsonb_typeof(c#>'{product,article}') is distinct from 'string' then raise exception 'INVALID_ARTICLE'; end if;
  article:=btrim(c#>>'{product,article}');
  if length(article)>100 then raise exception 'INVALID_ARTICLE'; end if;
 elsif kind='productUpdate' then
  select value->>'article' into article from jsonb_array_elements(s->'products') where value->>'id'=c#>>'{product,id}';
 end if;
 result:=private.apply_store_command_before_articles(s,c,op,stamp,is_admin);
 if kind in ('product','productUpdate') and article is not null then
  select ordinality::integer-1 into pos from jsonb_array_elements(result->'products') with ordinality x(value,ordinality) where value->>'id'=c#>>'{product,id}';
  if pos is not null then result:=jsonb_set(result,array['products',pos::text,'article'],to_jsonb(article),true); end if;
 end if;
 return result;
end $$;
revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
revoke all on function private.apply_store_command_before_articles(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;

-- Article changes belong to the existing immutable product audit.
do $$ declare definition text;
begin
 definition:=pg_get_functiondef('private.audit_store_crm_snapshot()'::regprocedure);
 if position('''name'',''code'',''category''' in definition)=0 then raise exception 'UNEXPECTED_AUDIT_FUNCTION'; end if;
 definition:=replace(definition,'''name'',''code'',''category''','''name'',''code'',''article'',''category''');
 definition:=replace(definition,'when ''code'' then ''Код / QR''','when ''code'' then ''Код / QR'' when ''article'' then ''Артикул''');
 execute definition;
end $$;

-- Recover articles from the original import ledger without changing stock or prices.
insert into private.store_backups(org_id,payload,reason)
 select org_id,payload,'manual' from public.store_crm_snapshots s
 where exists(select 1 from private.store_commands c where c.org_id=s.org_id and c.command ? 'sourceImport');
update public.store_crm_snapshots s set payload=jsonb_set(s.payload,'{products}',(
 select jsonb_agg(case when p ? 'article' or source.article is null then p else p||jsonb_build_object('article',source.article) end order by ordinality)
 from jsonb_array_elements(s.payload->'products') with ordinality x(p,ordinality)
 left join lateral (select btrim(c.command#>>'{sourceImport,original,Артикул}') as article from private.store_commands c
  where c.org_id=s.org_id and c.id='import-'||(p->>'id') and c.command ? 'sourceImport' limit 1) source on true
)),updated_at=clock_timestamp()
where exists(select 1 from private.store_commands c where c.org_id=s.org_id and c.command ? 'sourceImport');
