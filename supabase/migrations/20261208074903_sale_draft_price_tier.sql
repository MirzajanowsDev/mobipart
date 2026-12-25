-- Draft values are allowlisted. Add the sale price tier without changing the
-- representation of existing drafts or the command used to record a sale.
do $migration$
declare
  original text;
  keys constant text := $old$'customerName','due','dueTime','documentEnabled')$old$;
  marker constant text := $old$for pair in select * from jsonb_each(c->'values') loop$old$;
begin
  original := pg_get_functiondef(
    'private.apply_store_command_before_expense_editing(jsonb,jsonb,text,timestamptz,boolean)'::regprocedure
  );
  if length(original)-length(replace(original,keys,''))<>length(keys)
     or length(original)-length(replace(original,marker,''))<>length(marker) then
    raise exception 'UNEXPECTED_DRAFT_PRICE_TIER_FUNCTION';
  end if;
  original := replace(original,keys,$new$'customerName','due','dueTime','documentEnabled','salePriceTier')$new$);
  original := replace(original,marker,$new$if c->'values' ? 'salePriceTier' and
     coalesce(c#>>'{values,salePriceTier}','') not in ('wholesale','dealer') then raise exception 'INVALID_DRAFT'; end if;
  $new$||marker);
  execute original;
end;
$migration$;
