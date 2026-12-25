-- Keep the existing command endpoint compatible with older clients.
create function public.execute_store_command_delta(
  p_command jsonb, p_id text, p_org_id uuid, p_updated_at timestamptz,
  p_role text, p_activity_id bigint
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  member public.memberships;
  revision timestamptz;
  before_state jsonb;
  after_state jsonb;
  response jsonb;
  patch jsonb;
  field record;
  offset_rows integer;
  row_patch jsonb;
begin
  -- Use the same membership check and lock order as the command endpoint.
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  member := private.store_member();
  perform 1 from public.organizations where id = member.org_id for update;
  member := private.store_member();
  select updated_at into revision from public.store_crm_snapshots
    where org_id = member.org_id for update;

  if p_org_id = member.org_id and p_updated_at = revision and
     p_role = (case when member.role in ('OWNER', 'MANAGER') then 'admin' else 'user' end) then
    before_state := public.get_store_crm_context();
  end if;

  after_state := public.execute_store_command(p_command, p_id);
  if before_state is null
     or p_activity_id is distinct from coalesce((before_state #>> '{activity,0,id}')::bigint, 0)
     or before_state->'orgId' is distinct from after_state->'orgId'
     or before_state->'role' is distinct from after_state->'role'
     or jsonb_typeof(before_state->'payload') is distinct from 'object'
     or jsonb_typeof(after_state->'payload') is distinct from 'object' then
    return after_state;
  end if;

  -- Both states come from the same role-filtered view. Include drafts in full
  -- because their visibility can change with time even at the same revision.
  patch := jsonb_build_object(
    'set', '{}'::jsonb,
    'remove', coalesce((
      select jsonb_agg(key) from jsonb_object_keys(before_state->'payload') as keys(key)
      where not (after_state->'payload' ? key)
    ), '[]'::jsonb),
    'arrays', '{}'::jsonb
  );
  for field in
    select key, before_state->'payload'->key as previous, value as next
    from jsonb_each(after_state->'payload')
    where key = 'drafts' or before_state->'payload'->key is distinct from value
  loop
    if field.key <> 'drafts' and jsonb_typeof(field.previous) = 'array'
       and jsonb_typeof(field.next) = 'array' then
      offset_rows := 0;
      if field.key = 'activity' then
        select count(*)::integer into offset_rows
        from jsonb_array_elements(field.next) a
        where (a->>'id')::bigint > p_activity_id;
      end if;
      select coalesce(jsonb_agg(jsonb_build_array(n.position - 1, n.value)
                                order by n.position), '[]'::jsonb) into row_patch
      from jsonb_array_elements(field.next) with ordinality n(value, position)
      left join jsonb_array_elements(field.previous) with ordinality p(value, position)
        on p.position + offset_rows = n.position
      where p.value is distinct from n.value;

      patch := jsonb_set(patch, array['arrays', field.key],
        jsonb_build_object('length', jsonb_array_length(field.next),
                           'offset', offset_rows, 'rows', row_patch));
    else
      patch := jsonb_set(patch, array['set', field.key], field.next);
    end if;
  end loop;

  response := (after_state - 'payload' - 'activity') || jsonb_build_object(
    'kind', 'delta',
    'baseUpdatedAt', before_state->'updatedAt',
    'baseActivityId', p_activity_id,
    'patch', patch
  );
  -- Large imports and other broad changes can be cheaper as complete snapshots.
  if octet_length(response::text) >= octet_length(after_state::text) then
    return after_state;
  end if;
  return response;
end;
$$;

revoke all on function public.execute_store_command_delta(jsonb,text,uuid,timestamptz,text,bigint)
  from public, anon;
grant execute on function public.execute_store_command_delta(jsonb,text,uuid,timestamptz,text,bigint)
  to authenticated;
