alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean) rename to apply_store_command_before_receipt_phone;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare result jsonb; phone text; current_phone text; base_command jsonb;
begin
 if c->>'type' is distinct from 'receiptDetails' then
  return private.apply_store_command_before_receipt_phone(s,c,op,stamp,is_admin);
 end if;
 current_phone:=coalesce(s#>>'{receiptDetails,phone}','0773021111, 0553024111');
 if c ? 'phone' then
  if jsonb_typeof(c->'phone') is distinct from 'string' or jsonb_typeof(c#>'{expected,phone}') is distinct from 'string' then raise exception 'INVALID_RECEIPT_DETAILS'; end if;
  phone:=btrim(c->>'phone');
  if length(phone)>100 then raise exception 'INVALID_RECEIPT_DETAILS'; end if;
  if current_phone is distinct from c#>>'{expected,phone}' then raise exception 'STALE_RECEIPT_DETAILS'; end if;
 else
  phone:=s#>>'{receiptDetails,phone}';
 end if;
 base_command:=jsonb_set(c- 'phone','{expected}',coalesce(c->'expected','{}'::jsonb)-'phone',true);
 result:=private.apply_store_command_before_receipt_phone(s,base_command,op,stamp,is_admin);
 if phone is not null then result:=jsonb_set(result,'{receiptDetails,phone}',to_jsonb(phone),true); end if;
 return result;
end $$;
revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
revoke all on function private.apply_store_command_before_receipt_phone(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
