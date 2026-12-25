alter function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean)
  rename to apply_store_command_before_document_restore;

create function private.apply_store_command(s jsonb,c jsonb,op text,stamp timestamptz,is_admin boolean)
returns jsonb language plpgsql set search_path = '' as $$
declare
  kind text := c->>'type';
  target text := c->>'movementId';
  entry jsonb;
  position bigint;
  result jsonb;
begin
  if kind not in ('documentHide', 'documentRestore') or kind is null then
    result := private.apply_store_command_before_document_restore(s,c,op,stamp,is_admin);
    -- Editing an existing sale can rebuild its movement. Preserve the archive state.
    if kind = 'saleUpdate' and exists (
      select 1 from jsonb_array_elements(s->'movements') as previous(entry)
      where previous.entry->>'id' = c->>'saleId' and previous.entry->'documentHidden' = 'true'::jsonb
    ) then
      select ordinality - 1 into position
        from jsonb_array_elements(result->'movements') with ordinality as updated(item, ordinality)
        where item->>'id' = c->>'saleId';
      if position is not null then
        result := jsonb_set(result, array['movements', position::text, 'documentHidden'], 'true'::jsonb);
      end if;
    end if;
    return result;
  end if;

  if not is_admin then raise exception 'ADMIN_REQUIRED'; end if;
  if jsonb_typeof(c->'movementId') is distinct from 'string' or
     op is null or length(op) not between 1 and 128 then raise exception 'INVALID_COMMAND'; end if;
  if s->'processed' ? op then return s; end if;

  select item, ordinality - 1 into entry, position
    from jsonb_array_elements(s->'movements') with ordinality as entries(item, ordinality)
    where item->>'id' = target;
  if entry is null or entry->'voided' = 'true'::jsonb or not coalesce(
    (entry->>'kind' = 'sale' and entry->'documentEnabled' is distinct from 'false'::jsonb)
    or entry->>'kind' = 'return'
    or entry->>'stockDocument' in ('supplierReceipt','branchTransferSend','branchTransferAccept'), false
  ) then
    raise exception 'DOCUMENT_NOT_FOUND';
  end if;
  entry := case when kind = 'documentHide' then entry || '{"documentHidden":true}'::jsonb
                else entry - 'documentHidden' end;
  s := jsonb_set(s, array['movements', position::text], entry);
  return jsonb_set(s, '{processed}', coalesce(s->'processed','[]'::jsonb) || to_jsonb(op), true);
end;
$$;

revoke all on function private.apply_store_command(jsonb,jsonb,text,timestamptz,boolean),
  private.apply_store_command_before_document_restore(jsonb,jsonb,text,timestamptz,boolean)
  from public, anon, authenticated;
