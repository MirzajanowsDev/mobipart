do $$ begin
 if to_regprocedure('private.apply_store_command_before_document_currency(jsonb,jsonb,text,timestamp with time zone,boolean)') is null then
  alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
   rename to apply_store_command_before_document_currency;
 end if;
end $$;

create or replace function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare
 kind text:=c->>'type';
 movement_id text:=op;
 document_currency jsonb:=c->'documentCurrency';
 frozen_currency jsonb;
 result jsonb;
 position integer;
begin
 result:=private.apply_store_command_before_document_currency(s,c,op,stamp,is_admin);
 if kind not in ('sale','saleUpdate','supplierReceipt') or coalesce(s->'processed' ? op,false) then
  return result;
 end if;
 if kind='saleUpdate' then
  movement_id:=c->>'saleId';
  select value->'documentCurrency' into frozen_currency
  from jsonb_array_elements(s->'movements') where value->>'id'=movement_id;
  document_currency:=coalesce(frozen_currency,c#>'{sale,documentCurrency}');
 end if;
 if document_currency is null then return result; end if;
 if frozen_currency is null and document_currency <> '{"currency":"KGS"}'::jsonb
    and (jsonb_typeof(s->'dollarRate') is distinct from 'number'
         or document_currency is distinct from jsonb_build_object('currency','USD','dollarRate',s->'dollarRate')) then
  raise exception 'DOCUMENT_RATE_CHANGED';
 end if;
 select ordinality::integer-1 into strict position
 from jsonb_array_elements(result->'movements') with ordinality where value->>'id'=movement_id;
 return jsonb_set(result,array['movements',position::text,'documentCurrency'],document_currency);
end $$;

revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
 private.apply_store_command_before_document_currency(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
