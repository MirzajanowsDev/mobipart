alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean) rename to apply_store_command_before_saved_exchange_rate;
create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare kind text:=c->>'type'; target text:=op; previous jsonb; result jsonb; rate jsonb; position integer;
begin
 result:=private.apply_store_command_before_saved_exchange_rate(s,c,op,stamp,is_admin);
 if kind not in ('sale','saleUpdate','supplierReceipt') or coalesce(s->'processed' ? op,false) then return result; end if;
 if kind='saleUpdate' then
  target:=c->>'saleId';
  select value into previous from jsonb_array_elements(s->'movements') where value->>'id'=target;
  rate:=coalesce(previous->'rateAtOperation',case when previous#>>'{documentCurrency,currency}'='USD' then previous#>'{documentCurrency,dollarRate}' end);
 else
  if jsonb_typeof(s->'dollarRate')='number' and (s->>'dollarRate')::numeric between 1 and 100000 and (s->>'dollarRate')::numeric=trunc((s->>'dollarRate')::numeric) then rate:=s->'dollarRate'; end if;
 end if;
 if rate is null then return result; end if;
 select ordinality::integer-1 into strict position from jsonb_array_elements(result->'movements') with ordinality where value->>'id'=target;
 return jsonb_set(result,array['movements',position::text,'rateAtOperation'],rate,true);
end $$;
revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean), private.apply_store_command_before_saved_exchange_rate(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
