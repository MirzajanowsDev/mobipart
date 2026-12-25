-- Keep the public operation ledger unchanged. Only the in-memory working copy
-- used to rebuild a sale may reuse the ID of the original movement.
do $migration$
declare
  original text;
  patched text;
  rebuild constant text := $old$working:=private.apply_store_command(working,c->'sale',m->>'id',(m->>'at')::timestamptz,true);$old$;
  find_rebuilt constant text := $old$select value into replacement from jsonb_array_elements(working->'movements') where value->>'id'=m->>'id';$old$;
begin
  original := pg_get_functiondef(
    'private.apply_store_command_before_document_options(jsonb,jsonb,text,timestamptz,boolean)'::regprocedure
  );
  if length(original)-length(replace(original,rebuild,''))<>length(rebuild)
     or length(original)-length(replace(original,find_rebuilt,''))<>length(find_rebuilt)
     or strpos(original,$check$coalesce(working->'processed','[]'::jsonb) - (m->>'id')$check$)>0 then
    raise exception 'UNEXPECTED_SALE_EDIT_FUNCTION';
  end if;

  patched := replace(original,rebuild,$new$working:=jsonb_set(working,'{processed}',coalesce(working->'processed','[]'::jsonb) - (m->>'id'),true);
   $new$||rebuild);
  patched := replace(patched,find_rebuilt,find_rebuilt||$new$
   if replacement is null then raise exception 'STALE_STATE'; end if;$new$);
  execute patched;
end;
$migration$;
