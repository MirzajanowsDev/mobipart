do $migration$
declare original text; updated text;
begin
 original:=pg_get_functiondef('private.apply_store_command_before_expense_void(jsonb,jsonb,text,timestamptz,boolean)'::regprocedure);
 if position('if price<catalog_price then raise exception ''SALE_PRICE_TOO_LOW''; end if;' in original)=0 or position('if price>catalog_price then' in original)=0 then
  raise exception 'Unexpected sale-price function; no changes applied';
 end if;
 updated:=replace(original,'if price<catalog_price then raise exception ''SALE_PRICE_TOO_LOW''; end if;','');
 updated:=replace(updated,'if price>catalog_price then','if price<>catalog_price then');
 execute updated;
end $migration$;
