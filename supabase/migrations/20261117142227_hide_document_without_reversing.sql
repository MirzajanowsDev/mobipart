alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean) rename to apply_store_command_before_document_hide;
create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare target text:=c->>'movementId'; entry jsonb; movements jsonb;
begin
 if c->>'type' is distinct from 'documentHide' then return private.apply_store_command_before_document_hide(s,c,op,stamp,is_admin); end if;
 if not is_admin then raise exception 'ADMIN_REQUIRED'; end if;
 if op is null or length(op) not between 1 and 128 then raise exception 'INVALID_COMMAND'; end if;
 if s->'processed' ? op then return s; end if;
 select value into entry from jsonb_array_elements(coalesce(s->'movements','[]'::jsonb)) where value->>'id'=target;
 if entry is null or coalesce((entry->>'voided')::boolean,false) or (entry->>'kind' not in ('sale','return') and coalesce(entry->>'stockDocument','') not in ('supplierReceipt','branchTransferSend','branchTransferAccept')) then raise exception 'DOCUMENT_NOT_FOUND'; end if;
 select coalesce(jsonb_agg(case when value->>'id'=target then jsonb_set(value,'{documentHidden}','true'::jsonb,true) else value end order by n),'[]'::jsonb) into movements from jsonb_array_elements(s->'movements') with ordinality x(value,n);
 s:=jsonb_set(s,'{movements}',movements,true);
 return jsonb_set(s,'{processed}',coalesce(s->'processed','[]'::jsonb)||to_jsonb(op),true);
end $$;
revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean), private.apply_store_command_before_document_hide(jsonb,jsonb,text,timestamptz,boolean) from public,anon,authenticated;
