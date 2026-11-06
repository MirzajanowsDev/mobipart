begin;
do $$
declare member record; r jsonb; id text; old_money jsonb; replay jsonb;
begin
 for member in select distinct on (role) user_id,role from public.memberships order by role loop
  perform set_config('request.jwt.claim.sub',member.user_id::text,true);
  r:=public.get_store_crm_context();old_money:=r#>'{payload,movements}';
  id:='draft-api-qa-'||gen_random_uuid()::text;
  r:=public.execute_store_command('{"type":"draftSave","kind":"payment","values":{"amount":"1"},"cart":{}}',id);
  if not exists(select 1 from jsonb_array_elements(r#>'{payload,drafts}') d where d->>'id'=id) then raise exception 'FAIL API save for %',member.role; end if;
  if r#>'{payload,movements}'<>old_money then raise exception 'FAIL draft affected money';end if;
  replay:=public.execute_store_command('{"type":"draftSave","kind":"payment","values":{"amount":"1"},"cart":{}}',id);
  if (select count(*) from jsonb_array_elements(replay#>'{payload,drafts}') d where d->>'id'=id)<>1 then raise exception 'FAIL duplicated draft retry';end if;
  r:=public.execute_store_command(jsonb_build_object('type','draftDelete','draftId',id),id||'-delete');
  if exists(select 1 from jsonb_array_elements(r#>'{payload,drafts}') d where d->>'id'=id) then raise exception 'FAIL API delete for %',member.role; end if;
 end loop;
end $$;
rollback;
