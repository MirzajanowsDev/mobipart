-- Compare rows in a single set operation. Keep existing audit entries,
-- field masking, actor handling and grants in the installed functions.
do $migration$
declare
 definition text;
 old_catalog constant text := $old$
  for item in select value from jsonb_array_elements(coalesce(new_payload->'products', '[]'::jsonb)) loop
    select value into old_item
    from jsonb_array_elements(coalesce(old_payload->'products', '[]'::jsonb))
    where value->>'id' = item->>'id' limit 1;
$old$;
 new_catalog constant text := $new$
  for item, old_item in
    select next_row.value, prior.value
    from jsonb_array_elements(coalesce(new_payload->'products', '[]'::jsonb))
      with ordinality next_row(value, ord)
    left join (
      select distinct on (value->>'id') value->>'id' as id, value
      from jsonb_array_elements(coalesce(old_payload->'products', '[]'::jsonb))
        with ordinality previous(value, ord)
      order by value->>'id', ord
    ) prior on prior.id = next_row.value->>'id'
    where next_row.value is distinct from prior.value
    order by next_row.ord
  loop
$new$;
 old_debts constant text := $old$
  for item in select value from jsonb_array_elements(coalesce(new_payload->'debts', '[]'::jsonb)) loop
    select value into old_item
    from jsonb_array_elements(coalesce(old_payload->'debts', '[]'::jsonb))
    where value->>'id' = item->>'id' limit 1;
$old$;
 new_debts constant text := $new$
  for item, old_item in
    select next_row.value, prior.value
    from jsonb_array_elements(coalesce(new_payload->'debts', '[]'::jsonb))
      with ordinality next_row(value, ord)
    left join (
      select distinct on (value->>'id') value->>'id' as id, value
      from jsonb_array_elements(coalesce(old_payload->'debts', '[]'::jsonb))
        with ordinality previous(value, ord)
      order by value->>'id', ord
    ) prior on prior.id = next_row.value->>'id'
    where next_row.value is distinct from prior.value
    order by next_row.ord
  loop
$new$;
 old_movements constant text := $old$
 for m in select value from jsonb_array_elements(new.payload->'movements') loop
  select value into prior from jsonb_array_elements(old.payload->'movements') where value->>'id'=m->>'id';
  if prior is not null and prior is distinct from m then
$old$;
 new_movements constant text := $new$
 for m, prior in
  select next_row.value, previous.value
  from jsonb_array_elements(new.payload->'movements') with ordinality next_row(value, ord)
  join (
   select distinct on (value->>'id') value->>'id' as id, value
   from jsonb_array_elements(old.payload->'movements') with ordinality row_data(value, ord)
   order by value->>'id', ord
  ) previous on previous.id = next_row.value->>'id'
  where next_row.value is distinct from previous.value
  order by next_row.ord
 loop
  if prior is not null then
$new$;
begin
 definition := replace(pg_get_functiondef('private.audit_store_crm_snapshot()'::regprocedure),chr(13)||chr(10),chr(10));
 if position(old_catalog in definition)=0 or position(old_debts in definition)=0 then
  raise exception 'UNEXPECTED_CATALOG_AUDIT_FUNCTION';
 end if;
 execute replace(replace(definition,old_catalog,new_catalog),old_debts,new_debts);

 definition := replace(pg_get_functiondef('private.audit_debt_operation_changes()'::regprocedure),chr(13)||chr(10),chr(10));
 if position(old_movements in definition)=0 or position(E'begin\n actor:=' in definition)=0 then
  raise exception 'UNEXPECTED_MOVEMENT_AUDIT_FUNCTION';
 end if;
 definition := replace(definition,E'begin\n actor:=',E'begin\n if new.payload->''movements'' is not distinct from old.payload->''movements'' then\n  return new;\n end if;\n actor:=');
 execute replace(definition,old_movements,new_movements);
end
$migration$;
