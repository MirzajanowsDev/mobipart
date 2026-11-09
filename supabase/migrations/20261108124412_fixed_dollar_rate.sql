alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
 rename to apply_store_command_before_dollar_rate;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare rate integer;
begin
 if c->>'type' is distinct from 'dollarRate' then
  return private.apply_store_command_before_dollar_rate(s,c,op,stamp,is_admin);
 end if;
 if not coalesce(is_admin,false) then raise exception 'ADMIN_REQUIRED'; end if;
 if op is null or length(op) not between 1 and 128 then raise exception 'INVALID_COMMAND'; end if;
 if coalesce(s->'processed' ? op,false) then return s; end if;
 if jsonb_typeof(c->'rate') is distinct from 'number' or
    coalesce(c->>'rate','') !~ '^[0-9]{1,6}$' then
  raise exception 'INVALID_NUMBER';
 end if;
 rate:=(c->>'rate')::integer;
 if rate not between 1 and 100000 then raise exception 'INVALID_NUMBER'; end if;
 if coalesce(s->'dollarRate','null'::jsonb) is distinct from c->'expected' then
  raise exception 'STALE_STATE';
 end if;
 return jsonb_set(
  jsonb_set(s-'activity','{dollarRate}',to_jsonb(rate)),
  '{processed}',coalesce(s->'processed','[]'::jsonb)||to_jsonb(op)
 );
end $$;

revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
 private.apply_store_command_before_dollar_rate(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
